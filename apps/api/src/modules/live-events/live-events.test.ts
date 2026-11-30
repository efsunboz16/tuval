import type {
  ErrorBody,
  LiveEventDetail,
  LiveEventJoined,
  LiveEventsPage,
  ManagedLiveEvent,
  PostDetail,
} from '@tuval/shared';
import { and, eq, inArray } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDb, type Db } from '../../db/client';
import {
  clubMembers,
  clubs,
  liveEventLog,
  liveEventParticipants,
  liveEvents,
  posts,
  user,
} from '../../db/schema';
import { createMemoryRevalidator } from '../../lib/revalidate';
import type { Actor } from '../../lib/session';
import { buildTestApp, TEST_APP_URL } from '../../test/app';
import { createPerson, createTestClub, randomWord } from '../../test/clubs';
import { TEST_DATABASE_URL } from '../../test/config';
import { useTestDb } from '../../test/db';
import type { NewClub } from '../clubs/repository';
import { joinLiveEvent } from './service';

const HOUR = 60 * 60 * 1000;

/** Live events: setting up and joining (ROADMAP 11.1, docs/EVENTS.md). */
describe('live events', () => {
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

  async function staffedClub(values: Partial<NewClub> = {}) {
    const owner = await createPerson(testDb.db);
    const admin = await createPerson(testDb.db);
    const member = await createPerson(testDb.db);
    const outsider = await createPerson(testDb.db);
    const club = await createTestClub(testDb.db, owner, {
      values,
      members: [
        { actor: admin, role: 'admin' },
        { actor: member, role: 'member' },
      ],
    });
    return { club, owner, admin, member, outsider };
  }

  /** A draft with the wizard filled in, two days ahead. */
  async function draft(
    admin: Actor,
    slug: string,
    fields: Record<string, unknown> = {},
  ): Promise<ManagedLiveEvent> {
    const { send } = client(admin);
    const created = await send('POST', `/clubs/${slug}/live-events`, {
      type: 'live_drawing',
      title: `Canlı Çizim ${randomWord()}`,
    });
    expect(created.status).toBe(201);
    const event = (await created.json()) as ManagedLiveEvent;
    const res = await send('PATCH', `/live-events/${event.id}`, {
      expectedUpdatedAt: event.updatedAt,
      description: 'Bir saatte bir natürmort.\n\nKâğıt ve kalem bizden.',
      location: 'Resim atölyesi',
      capacity: 30,
      scheduledAt: new Date(Date.now() + 48 * HOUR).toISOString(),
      ...fields,
    });
    expect(res.status).toBe(200);
    return (await res.json()) as ManagedLiveEvent;
  }

  async function published(admin: Actor, slug: string, fields: Record<string, unknown> = {}) {
    const event = await draft(admin, slug, fields);
    const res = await client(admin).send('POST', `/live-events/${event.id}/publish`);
    expect(res.status).toBe(200);
    return (await res.json()) as ManagedLiveEvent;
  }

  const detail = async (actor: Actor | null, slug: string) => {
    const res = await client(actor).send('GET', `/live-events/${slug}`);
    expect(res.status).toBe(200);
    return (await res.json()) as LiveEventDetail;
  };

  const join = (actor: Actor, id: string) => client(actor).send('POST', `/live-events/${id}/join`);

  const logKinds = async (eventId: string) =>
    (
      await testDb.db
        .select({ kind: liveEventLog.kind })
        .from(liveEventLog)
        .where(eq(liveEventLog.eventId, eventId))
        .orderBy(liveEventLog.at, liveEventLog.id)
    ).map((row) => row.kind);

  it('is drafted by the club’s admins, out of sight until published with its event post', async () => {
    const { club, admin, member } = await staffedClub();
    const forbidden = await client(member).send('POST', `/clubs/${club.slug}/live-events`, {
      type: 'live_drawing',
      title: 'Yok',
    });
    expect(forbidden.status).toBe(403);

    const event = await draft(admin, club.slug);
    expect(event.status).toBe('draft');
    expect(event.settings).toMatchObject({ type: 'live_drawing', slideSeconds: 30 });
    expect((await client(member).send('GET', `/live-events/${event.slug}`)).status).toBe(404);

    const { send, revalidator } = client(admin);
    const res = await send('POST', `/live-events/${event.id}/publish`);
    expect(res.status).toBe(200);
    const out = (await res.json()) as ManagedLiveEvent;
    expect(out.status).toBe('published');
    expect(out.postSlug).not.toBeNull();
    expect(revalidator.events.map((e) => e.type)).toEqual(['live_event', 'post']);

    // The event post: an `event` for the members, with the time and place, linked back.
    const [post] = await testDb.db.select().from(posts).where(eq(posts.liveEventId, event.id));
    expect(post).toMatchObject({
      type: 'event',
      visibility: 'members',
      status: 'published',
      title: event.title,
      eventLocation: 'Resim atölyesi',
    });
    expect(post?.eventStartsAt?.toISOString()).toBe(event.scheduledAt);
    const postRes = await client(member).send('GET', `/posts/${out.postSlug}`);
    expect(postRes.status).toBe(200);
    expect(((await postRes.json()) as PostDetail).liveEventSlug).toBe(event.slug);

    expect((await detail(member, event.slug)).viewer).toEqual({
      joined: false,
      canJoin: true,
      blockedBy: null,
      manages: false,
    });
    expect(await logKinds(event.id)).toEqual(['created', 'published']);
  });

  it('goes out only with a time ahead and its type’s settings', async () => {
    const { club, admin } = await staffedClub();
    const event = await draft(admin, club.slug, { scheduledAt: null });
    const res = await client(admin).send('POST', `/live-events/${event.id}/publish`);
    expect(res.status).toBe(400);
    expect(await errorCode(res)).toBe('LIVE_EVENT_INCOMPLETE');

    const past = await draft(admin, club.slug, {
      scheduledAt: new Date(Date.now() - HOUR).toISOString(),
    });
    const late = await client(admin).send('POST', `/live-events/${past.id}/publish`);
    expect(late.status).toBe(400);

    const bad = await client(admin).send('PATCH', `/live-events/${event.id}`, {
      expectedUpdatedAt: event.updatedAt,
      settings: {
        type: 'live_drawing',
        drawMinutes: 1,
        submitGraceSeconds: 0,
        slideSeconds: 30,
        anonymousVoting: true,
      },
    });
    expect(bad.status).toBe(400);
    const tooMany = await client(admin).send('PATCH', `/live-events/${event.id}`, {
      expectedUpdatedAt: event.updatedAt,
      capacity: 101,
    });
    expect(tooMany.status).toBe(400);
  });

  it('keeps its post in step, and fixes the audience once out', async () => {
    const { club, admin, member } = await staffedClub();
    const event = await published(admin, club.slug, { audience: 'all_users' });
    const [before] = await testDb.db.select().from(posts).where(eq(posts.liveEventId, event.id));
    expect(before?.visibility).toBe('public');

    const later = new Date(Date.now() + 72 * HOUR).toISOString();
    const res = await client(admin).send('PATCH', `/live-events/${event.id}`, {
      expectedUpdatedAt: event.updatedAt,
      title: 'Yeni ad',
      scheduledAt: later,
      location: 'Konferans salonu',
    });
    expect(res.status).toBe(200);
    const updated = (await res.json()) as ManagedLiveEvent;
    expect(updated.slug).toBe(event.slug); // the address stays once out
    const [after] = await testDb.db.select().from(posts).where(eq(posts.liveEventId, event.id));
    expect(after).toMatchObject({ title: 'Yeni ad', eventLocation: 'Konferans salonu' });
    expect(after?.eventStartsAt?.toISOString()).toBe(later);

    const audience = await client(admin).send('PATCH', `/live-events/${event.id}`, {
      expectedUpdatedAt: updated.updatedAt,
      audience: 'club_members',
    });
    expect(audience.status).toBe(409);
    expect(await errorCode(audience)).toBe('LIVE_EVENT_LOCKED');

    // Someone else's save in between: the stale one is a conflict.
    const stale = await client(admin).send('PATCH', `/live-events/${event.id}`, {
      expectedUpdatedAt: event.updatedAt,
      title: 'Eski sürüm',
    });
    expect(stale.status).toBe(409);
    expect(await errorCode(stale)).toBe('CONFLICT');

    expect((await join(member, event.id)).status).toBe(200);
    const shrink = await client(admin).send('PATCH', `/live-events/${event.id}`, {
      expectedUpdatedAt: updated.updatedAt,
      capacity: 2,
    });
    expect(shrink.status).toBe(200);
  });

  it('never takes the capacity below those who joined', async () => {
    const { club, admin, member, owner } = await staffedClub();
    const event = await published(admin, club.slug, { capacity: 3 });
    for (const person of [member, owner, admin]) {
      expect((await join(person, event.id)).status).toBe(200);
    }
    const res = await client(admin).send('GET', `/live-events/${event.id}/manage`);
    const fresh = (await res.json()) as ManagedLiveEvent;
    expect(fresh.participants.map((p) => p.userId)).toEqual([
      member.userId,
      owner.userId,
      admin.userId,
    ]);
    const shrink = await client(admin).send('PATCH', `/live-events/${event.id}`, {
      expectedUpdatedAt: fresh.updatedAt,
      capacity: 2,
    });
    expect(shrink.status).toBe(409);
    expect(await errorCode(shrink)).toBe('LIVE_EVENT_LOCKED');
  });

  it('keeps a members’ event to the members', async () => {
    const { club, admin, member, outsider } = await staffedClub();
    const event = await published(admin, club.slug);
    expect((await client(outsider).send('GET', `/live-events/${event.slug}`)).status).toBe(404);
    expect((await client(null).send('GET', `/live-events/${event.slug}`)).status).toBe(404);
    expect((await join(outsider, event.id)).status).toBe(404);
    expect((await join(member, event.id)).status).toBe(200);

    // Its post too: members only.
    expect((await client(outsider).send('GET', `/posts/${event.postSlug}`)).status).toBe(404);
  });

  it('opens one for all users to anyone signed in, when the club is public', async () => {
    const { club, admin, outsider } = await staffedClub();
    const event = await published(admin, club.slug, { audience: 'all_users' });
    expect((await detail(null, event.slug)).viewer.blockedBy).toBe('sign_in');
    expect((await detail(outsider, event.slug)).viewer.canJoin).toBe(true);
    const res = await join(outsider, event.id);
    expect(res.status).toBe(200);
    expect((await res.json()) as LiveEventJoined).toEqual({
      slug: event.slug,
      participantCount: 1,
    });
    // Joining again changes nothing.
    expect(
      ((await (await join(outsider, event.id)).json()) as LiveEventJoined).participantCount,
    ).toBe(1);
    expect((await detail(outsider, event.slug)).viewer).toMatchObject({
      joined: true,
      canJoin: false,
    });

    // A private club keeps even such an event to its members.
    const hidden = await staffedClub({ visibility: 'private' });
    const secret = await published(hidden.admin, hidden.club.slug, { audience: 'all_users' });
    expect((await client(hidden.outsider).send('GET', `/live-events/${secret.slug}`)).status).toBe(
      404,
    );
    expect((await join(hidden.member, secret.id)).status).toBe(200);
  });

  it('turns away people banned from the club', async () => {
    const { club, admin, outsider } = await staffedClub();
    await testDb.db
      .insert(clubMembers)
      .values({ clubId: club.id, userId: outsider.userId, role: 'member', status: 'banned' });
    const event = await published(admin, club.slug, { audience: 'all_users' });
    expect((await detail(outsider, event.slug)).viewer.blockedBy).toBe('not_eligible');
    const res = await join(outsider, event.id);
    expect(res.status).toBe(403);
  });

  it('is full at its capacity; leaving frees a place', async () => {
    const { club, admin, member, owner, outsider } = await staffedClub();
    const event = await published(admin, club.slug, { audience: 'all_users', capacity: 2 });
    expect((await join(member, event.id)).status).toBe(200);
    expect((await join(owner, event.id)).status).toBe(200);
    expect((await detail(outsider, event.slug)).viewer.blockedBy).toBe('full');
    const full = await join(outsider, event.id);
    expect(full.status).toBe(409);
    expect(await errorCode(full)).toBe('LIVE_EVENT_FULL');

    const left = await client(member).send('POST', `/live-events/${event.id}/leave`);
    expect(((await left.json()) as LiveEventJoined).participantCount).toBe(1);
    expect((await join(outsider, event.id)).status).toBe(200);
    // Back again after leaving, while there is room... there is none now.
    expect(await errorCode(await join(member, event.id))).toBe('LIVE_EVENT_FULL');
    expect(await logKinds(event.id)).toEqual([
      'created',
      'published',
      'joined',
      'joined',
      'left',
      'joined',
    ]);
  });

  it('opens a lobby with a six-digit code people join with', async () => {
    const { club, admin, member, outsider } = await staffedClub();
    const event = await published(admin, club.slug);
    expect(event.joinCode).toBeNull();
    const byMember = await client(member).send('POST', `/live-events/${event.id}/open-lobby`);
    expect(byMember.status).toBe(403);

    const res = await client(admin).send('POST', `/live-events/${event.id}/open-lobby`);
    expect(res.status).toBe(200);
    const lobby = (await res.json()) as ManagedLiveEvent;
    expect(lobby.status).toBe('lobby');
    expect(lobby.joinCode).toMatch(/^\d{6}$/);
    // Opening it again keeps the code.
    const again = (await (
      await client(admin).send('POST', `/live-events/${event.id}/open-lobby`)
    ).json()) as ManagedLiveEvent;
    expect(again.joinCode).toBe(lobby.joinCode);

    const joined = await client(member).send('POST', '/live-events/join-by-code', {
      code: lobby.joinCode,
    });
    expect(joined.status).toBe(200);
    expect(((await joined.json()) as LiveEventJoined).slug).toBe(event.slug);

    const wrong = String((Number(lobby.joinCode) + 1) % 1_000_000).padStart(6, '0');
    const bad = await client(member).send('POST', '/live-events/join-by-code', { code: wrong });
    expect(bad.status).toBe(404);
    expect(await errorCode(bad)).toBe('LIVE_EVENT_CODE_INVALID');
    // The code finds the event; it does not let an outsider into a members' event.
    const outside = await client(outsider).send('POST', '/live-events/join-by-code', {
      code: lobby.joinCode,
    });
    expect(await errorCode(outside)).toBe('LIVE_EVENT_CODE_INVALID');
    const shape = await client(member).send('POST', '/live-events/join-by-code', { code: '12ab' });
    expect(shape.status).toBe(400);
  });

  it('is cancelled with its post, and then takes no one', async () => {
    const { club, admin, member } = await staffedClub();
    const event = await published(admin, club.slug);
    await client(admin).send('POST', `/live-events/${event.id}/open-lobby`);
    const res = await client(admin).send('POST', `/live-events/${event.id}/cancel`);
    expect(res.status).toBe(200);
    const cancelled = (await res.json()) as ManagedLiveEvent;
    expect(cancelled).toMatchObject({ status: 'cancelled', joinCode: null, postSlug: null });
    const [post] = await testDb.db.select().from(posts).where(eq(posts.liveEventId, event.id));
    expect(post?.status).toBe('archived');
    const closed = await join(member, event.id);
    expect(closed.status).toBe(409);
    expect(await errorCode(closed)).toBe('LIVE_EVENT_CLOSED');
    const edit = await client(admin).send('PATCH', `/live-events/${event.id}`, {
      expectedUpdatedAt: cancelled.updatedAt,
      title: 'Geri',
    });
    expect(await errorCode(edit)).toBe('LIVE_EVENT_LOCKED');
  });

  it('deletes drafts only; joining closes once it runs', async () => {
    const { club, admin, member } = await staffedClub();
    const event = await draft(admin, club.slug);
    expect((await client(admin).send('DELETE', `/live-events/${event.id}`)).status).toBe(204);
    expect((await client(admin).send('GET', `/live-events/${event.id}/manage`)).status).toBe(404);

    const out = await published(admin, club.slug);
    expect(await errorCode(await client(admin).send('DELETE', `/live-events/${out.id}`))).toBe(
      'LIVE_EVENT_LOCKED',
    );
    await testDb.db.update(liveEvents).set({ status: 'drawing' }).where(eq(liveEvents.id, out.id));
    expect(await errorCode(await join(member, out.id))).toBe('LIVE_EVENT_CLOSED');
  });

  it('lists events for all users of listed clubs, and a club’s by who looks', async () => {
    const { club, admin, member, outsider } = await staffedClub();
    const open = await published(admin, club.slug, { audience: 'all_users' });
    const closed = await published(admin, club.slug);
    await draft(admin, club.slug, { audience: 'all_users' });

    const list = (await (await client(null).send('GET', '/live-events')).json()) as LiveEventsPage;
    const slugs = list.items.map((item) => item.slug);
    expect(slugs).toContain(open.slug);
    expect(slugs).not.toContain(closed.slug);

    const tab = async (actor: Actor | null) =>
      (
        (await (
          await client(actor).send('GET', `/clubs/${club.slug}/live-events`)
        ).json()) as LiveEventsPage
      ).items.map((item) => item.slug);
    expect(await tab(outsider)).toEqual([open.slug]);
    expect((await tab(member)).toSorted()).toEqual([open.slug, closed.slug].toSorted());

    const managedList = await client(admin).send('GET', `/clubs/${club.slug}/live-events/manage`);
    expect(((await managedList.json()) as { items: unknown[] }).items).toHaveLength(3);
    expect(
      (await client(member).send('GET', `/clubs/${club.slug}/live-events/manage`)).status,
    ).toBe(403);

    // Finished ones are past.
    await testDb.db
      .update(liveEvents)
      .set({ status: 'finished' })
      .where(eq(liveEvents.id, open.id));
    const past = (await (
      await client(null).send('GET', '/live-events?state=past')
    ).json()) as LiveEventsPage;
    expect(past.items.map((item) => item.slug)).toContain(open.slug);
  });
});

/**
 * The lock on joining, for real: separate connections with committed rows, so two people
 * truly race for the last place. Everything made here is deleted afterwards.
 */
describe('live event joining under concurrency', () => {
  let pool: pg.Pool;
  let db: Db;
  const users: string[] = [];
  const clubIds: string[] = [];

  beforeAll(() => {
    pool = new pg.Pool({ connectionString: TEST_DATABASE_URL, max: 8 });
    db = createDb(pool);
  });

  afterAll(async () => {
    if (clubIds.length > 0) {
      await db.delete(liveEvents).where(inArray(liveEvents.clubId, clubIds));
      await db.delete(clubs).where(inArray(clubs.id, clubIds));
    }
    if (users.length > 0) await db.delete(user).where(inArray(user.id, users));
    await pool.end();
  });

  it('gives the last place to one of two people joining at once', async () => {
    const owner = await createPerson(db);
    const first = await createPerson(db);
    const racers = [await createPerson(db), await createPerson(db)];
    users.push(owner.userId, first.userId, ...racers.map((r) => r.userId));
    const club = await createTestClub(db, owner, {
      members: [first, ...racers].map((actor) => ({ actor, role: 'member' as const })),
    });
    clubIds.push(club.id);
    const [event] = await db
      .insert(liveEvents)
      .values({
        clubId: club.id,
        type: 'live_drawing',
        title: 'Son yer',
        slug: `son-yer-${randomWord()}`,
        capacity: 2,
        status: 'published',
        scheduledAt: new Date(Date.now() + HOUR),
        settings: {
          type: 'live_drawing',
          drawMinutes: 30,
          submitGraceSeconds: 120,
          slideSeconds: 30,
          anonymousVoting: true,
        },
      })
      .returning();
    if (!event) throw new Error('live event insert failed');
    await joinLiveEvent(db, first, event.id);

    for (let round = 0; round < 3; round += 1) {
      const outcomes = await Promise.all(
        racers.map((racer) =>
          joinLiveEvent(db, racer, event.id).then(
            () => 'joined',
            (error: unknown) => (error as { code?: string }).code ?? String(error),
          ),
        ),
      );
      expect(outcomes.toSorted()).toEqual(['LIVE_EVENT_FULL', 'joined']);
      const rows = await db
        .select()
        .from(liveEventParticipants)
        .where(
          and(
            eq(liveEventParticipants.eventId, event.id),
            eq(liveEventParticipants.status, 'joined'),
          ),
        );
      expect(rows).toHaveLength(2);
      // Free the place again for the next round.
      await db.delete(liveEventParticipants).where(
        and(
          eq(liveEventParticipants.eventId, event.id),
          inArray(
            liveEventParticipants.userId,
            racers.map((r) => r.userId),
          ),
        ),
      );
    }
  });
});
