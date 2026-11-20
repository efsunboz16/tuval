import type {
  ClubDetail,
  ClubInvite,
  ClubMembersPage,
  ErrorBody,
  JoinOutcome,
  JoinRequests,
} from '@tuval/shared';
import { and, eq, inArray } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDb, type Db } from '../../db/client';
import { auditLogs, clubJoinRequests, clubMembers, clubs, user } from '../../db/schema';
import { createMemoryRevalidator } from '../../lib/revalidate';
import type { Actor } from '../../lib/session';
import { buildTestApp, TEST_APP_URL, testLogger } from '../../test/app';
import { createPerson, createTestClub } from '../../test/clubs';
import type { NewClub } from '../clubs/repository';
import { TEST_DATABASE_URL } from '../../test/config';
import { useTestDb } from '../../test/db';
import { reviewJoinRequest } from './service';

/** Join requests and running a club's members (ROADMAP 6.4). */
describe('club members', () => {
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
    const editor = await createPerson(testDb.db);
    const member = await createPerson(testDb.db);
    const club = await createTestClub(testDb.db, owner, {
      values,
      members: [
        { actor: admin, role: 'admin' },
        { actor: editor, role: 'editor' },
        { actor: member, role: 'member' },
      ],
    });
    return { club, owner, admin, editor, member };
  }

  async function count(clubId: string) {
    const [row] = await testDb.db.select().from(clubs).where(eq(clubs.id, clubId));
    return row?.memberCount;
  }

  async function membership(clubId: string, userId: string) {
    const [row] = await testDb.db
      .select()
      .from(clubMembers)
      .where(and(eq(clubMembers.clubId, clubId), eq(clubMembers.userId, userId)));
    return row;
  }

  async function auditActions(clubId: string) {
    const rows = await testDb.db.select().from(auditLogs).where(eq(auditLogs.targetId, clubId));
    return rows.map((row) => row.action);
  }

  describe('joining', () => {
    it('lets anyone signed in into an open club at once', async () => {
      const owner = await createPerson(testDb.db);
      const club = await createTestClub(testDb.db, owner, { values: { joinPolicy: 'open' } });
      const joiner = await createPerson(testDb.db);
      const { send, revalidator } = client(joiner);

      const res = await send('POST', `/clubs/${club.slug}/join-requests`, {});
      expect(res.status).toBe(201);
      expect((await res.json()) as JoinOutcome).toEqual({
        status: 'joined',
        club: { slug: club.slug },
      });
      expect((await membership(club.id, joiner.userId))?.role).toBe('member');
      expect(await count(club.id)).toBe(2);
      expect(await auditActions(club.id)).toEqual(['club.member.joined']);
      await Promise.resolve();
      expect(revalidator.tags()).toContain(`club:${club.slug}`);

      const again = await send('POST', `/clubs/${club.slug}/join-requests`, {});
      expect([again.status, await errorCode(again)]).toEqual([409, 'CLUB_ALREADY_MEMBER']);
    });

    it('turns people away by the club’s policy and state', async () => {
      const owner = await createPerson(testDb.db);
      const someone = await createPerson(testDb.db);
      const join = async (actor: Actor | null, slug: string) =>
        client(actor).send('POST', `/clubs/${slug}/join-requests`, {});

      const inviteOnly = await createTestClub(testDb.db, owner);
      let res = await join(someone, inviteOnly.slug);
      expect([res.status, await errorCode(res)]).toEqual([403, 'CLUB_JOIN_INVITE_ONLY']);

      const open = await createTestClub(testDb.db, owner, { values: { joinPolicy: 'open' } });
      expect((await join(null, open.slug)).status).toBe(401);
      const suspendedAccount = await createPerson(testDb.db, { status: 'suspended' });
      expect((await join(suspendedAccount, open.slug)).status).toBe(403);

      const hidden = await createTestClub(testDb.db, owner, {
        values: { joinPolicy: 'open', visibility: 'private' },
      });
      expect((await join(someone, hidden.slug)).status).toBe(404);
      const suspended = await createTestClub(testDb.db, owner, {
        values: { joinPolicy: 'open', status: 'suspended' },
      });
      expect((await join(someone, suspended.slug)).status).toBe(404);

      res = await client(someone).send('POST', `/clubs/${open.slug}/join-requests`, {
        message: 'x'.repeat(501),
      });
      expect(res.status).toBe(400);
    });

    it('files a request in a request club, shows it waiting, and lets it be taken back', async () => {
      const owner = await createPerson(testDb.db);
      const club = await createTestClub(testDb.db, owner, { values: { joinPolicy: 'request' } });
      const asker = await createPerson(testDb.db);
      const { send } = client(asker);

      const res = await send('POST', `/clubs/${club.slug}/join-requests`, {
        message: '  Cuma atölyesine gelmek istiyorum. ',
      });
      expect(res.status).toBe(201);
      expect(((await res.json()) as JoinOutcome).status).toBe('pending');
      expect(await membership(club.id, asker.userId)).toBeUndefined();
      expect(await count(club.id)).toBe(1);

      const detail = (await (await send('GET', `/clubs/${club.slug}`)).json()) as ClubDetail;
      expect(detail.viewer).toEqual({ role: null, joinRequest: 'pending' });

      const again = await send('POST', `/clubs/${club.slug}/join-requests`, {});
      expect([again.status, await errorCode(again)]).toEqual([409, 'CLUB_JOIN_REQUEST_PENDING']);

      expect((await send('DELETE', `/clubs/${club.slug}/join-requests/mine`)).status).toBe(204);
      expect((await send('DELETE', `/clubs/${club.slug}/join-requests/mine`)).status).toBe(404);
      const after = (await (await send('GET', `/clubs/${club.slug}`)).json()) as ClubDetail;
      expect(after.viewer.joinRequest).toBeNull();
      expect((await send('POST', `/clubs/${club.slug}/join-requests`, {})).status).toBe(201);
    });
  });

  describe('answering requests', () => {
    async function asked() {
      const staff = await staffedClub({ joinPolicy: 'request' });
      const asker = await createPerson(testDb.db);
      await client(asker).send('POST', `/clubs/${staff.club.slug}/join-requests`, {
        message: 'Merhaba',
      });
      return { ...staff, asker };
    }

    it('shows waiting requests to the club’s admins and owner only, without emails', async () => {
      const { club, owner, admin, editor, member, asker } = await asked();
      const res = await client(admin).send('GET', `/clubs/${club.slug}/join-requests`);
      expect(res.status).toBe(200);
      const list = (await res.json()) as JoinRequests;
      expect(list.items).toEqual([
        expect.objectContaining({
          userId: asker.userId,
          username: asker.username,
          message: 'Merhaba',
        }),
      ]);
      expect(JSON.stringify(list)).not.toContain('@example.com');
      expect((await client(owner).send('GET', `/clubs/${club.slug}/join-requests`)).status).toBe(
        200,
      );
      for (const actor of [editor, member, asker]) {
        const denied = await client(actor).send('GET', `/clubs/${club.slug}/join-requests`);
        expect(denied.status).toBe(403);
      }
    });

    it('makes a member of an approved request, once', async () => {
      const { club, admin, asker } = await asked();
      const [request] = (
        (await (
          await client(admin).send('GET', `/clubs/${club.slug}/join-requests`)
        ).json()) as JoinRequests
      ).items;
      const review = (decision: string) =>
        client(admin).send('PATCH', `/clubs/${club.slug}/join-requests/${request?.id}`, {
          decision,
        });

      expect((await review('approve')).status).toBe(204);
      expect((await membership(club.id, asker.userId))?.role).toBe('member');
      expect(await count(club.id)).toBe(5);
      const again = await review('reject');
      expect([again.status, await errorCode(again)]).toEqual([409, 'CLUB_JOIN_REQUEST_CLOSED']);
      expect(await auditActions(club.id)).toEqual(['club.join_request.approved']);

      const detail = (await (
        await client(asker).send('GET', `/clubs/${club.slug}`)
      ).json()) as ClubDetail;
      expect(detail.viewer).toEqual({ role: 'member', joinRequest: null });
    });

    it('turns a rejected request away, and lets the person ask again later', async () => {
      const { club, owner, asker, member } = await asked();
      const [request] = await testDb.db
        .select()
        .from(clubJoinRequests)
        .where(eq(clubJoinRequests.clubId, club.id));
      const res = await client(owner).send(
        'PATCH',
        `/clubs/${club.slug}/join-requests/${request?.id}`,
        { decision: 'reject' },
      );
      expect(res.status).toBe(204);
      expect(await membership(club.id, asker.userId)).toBeUndefined();
      expect(await auditActions(club.id)).toEqual(['club.join_request.rejected']);

      // Not this club's request, or not a request at all.
      const other = await createTestClub(testDb.db, owner, { values: { joinPolicy: 'request' } });
      const wrong = await client(owner).send(
        'PATCH',
        `/clubs/${other.slug}/join-requests/${request?.id}`,
        { decision: 'approve' },
      );
      expect(wrong.status).toBe(404);
      const forbidden = await client(member).send(
        'PATCH',
        `/clubs/${club.slug}/join-requests/${request?.id}`,
        { decision: 'approve' },
      );
      expect(forbidden.status).toBe(403);

      const askAgain = await client(asker).send('POST', `/clubs/${club.slug}/join-requests`, {});
      expect(askAgain.status).toBe(201);
    });
  });

  describe('running members', () => {
    const setRole = (actor: Actor, slug: string, userId: string, role: string) =>
      client(actor).send('PATCH', `/clubs/${slug}/members/${userId}`, { role });
    const remove = (actor: Actor, slug: string, userId: string, ban = false) =>
      client(actor).send('DELETE', `/clubs/${slug}/members/${userId}${ban ? '?ban=true' : ''}`);

    it('lets admins act only below themselves, and nobody on the owner', async () => {
      const { club, owner, admin, editor, member } = await staffedClub();

      expect((await setRole(admin, club.slug, member.userId, 'editor')).status).toBe(204);
      expect((await membership(club.id, member.userId))?.role).toBe('editor');
      // An admin makes no admins and does not touch another admin.
      expect((await setRole(admin, club.slug, member.userId, 'admin')).status).toBe(403);
      const peer = await createPerson(testDb.db);
      await testDb.db
        .insert(clubMembers)
        .values({ clubId: club.id, userId: peer.userId, role: 'admin' });
      expect((await setRole(admin, club.slug, peer.userId, 'member')).status).toBe(403);
      expect((await remove(admin, club.slug, peer.userId)).status).toBe(403);
      // The owner does.
      expect((await setRole(owner, club.slug, editor.userId, 'admin')).status).toBe(204);
      expect((await setRole(owner, club.slug, peer.userId, 'member')).status).toBe(204);

      // Nobody acts on the owner, or on themselves here; ownership moves only by transfer.
      expect((await setRole(admin, club.slug, owner.userId, 'member')).status).toBe(403);
      expect((await remove(admin, club.slug, owner.userId)).status).toBe(403);
      expect((await setRole(owner, club.slug, owner.userId, 'admin')).status).toBe(403);
      expect((await setRole(owner, club.slug, member.userId, 'owner')).status).toBe(400);
      expect((await setRole(member, club.slug, peer.userId, 'editor')).status).toBe(403);
      const outsider = await createPerson(testDb.db);
      expect((await setRole(owner, club.slug, outsider.userId, 'editor')).status).toBe(404);

      expect(await auditActions(club.id)).toEqual([
        'club.member.role_changed',
        'club.member.role_changed',
        'club.member.role_changed',
      ]);
    });

    it('removes a member, who may come back', async () => {
      const { club, admin, member } = await staffedClub({ joinPolicy: 'open' });
      expect((await remove(admin, club.slug, member.userId)).status).toBe(204);
      expect(await membership(club.id, member.userId)).toBeUndefined();
      expect(await count(club.id)).toBe(3);
      expect(await auditActions(club.id)).toEqual(['club.member.removed']);
      const back = await client(member).send('POST', `/clubs/${club.slug}/join-requests`, {});
      expect(back.status).toBe(201);
    });

    it('bans a member out of every way in, until the ban is lifted', async () => {
      const { club, owner, admin, editor, member } = await staffedClub({ joinPolicy: 'request' });
      expect((await remove(admin, club.slug, editor.userId, true)).status).toBe(204);
      expect(await membership(club.id, editor.userId)).toMatchObject({
        status: 'banned',
        role: 'member',
      });
      expect(await count(club.id)).toBe(3);

      // The banned see the club as outsiders, and cannot get back in.
      const detail = (await (
        await client(editor).send('GET', `/clubs/${club.slug}`)
      ).json()) as ClubDetail;
      expect(detail.viewer.role).toBeNull();
      const ask = await client(editor).send('POST', `/clubs/${club.slug}/join-requests`, {});
      expect([ask.status, await errorCode(ask)]).toEqual([403, 'CLUB_MEMBER_BANNED']);
      const invite = (await (
        await client(owner).send('POST', `/clubs/${club.slug}/invites`, {})
      ).json()) as ClubInvite;
      const accept = await client(editor).send('POST', `/invites/${invite.token}/accept`);
      expect(await errorCode(accept)).toBe('CLUB_MEMBER_BANNED');

      // Admins see who is banned; members do not.
      const banned = await client(admin).send('GET', `/clubs/${club.slug}/members?status=banned`);
      expect(((await banned.json()) as ClubMembersPage).items.map((item) => item.userId)).toEqual([
        editor.userId,
      ]);
      expect(
        (await client(member).send('GET', `/clubs/${club.slug}/members?status=banned`)).status,
      ).toBe(403);
      const active = (await (
        await client(member).send('GET', `/clubs/${club.slug}/members`)
      ).json()) as ClubMembersPage;
      expect(active.items.map((item) => item.userId)).not.toContain(editor.userId);

      // Lifting the ban makes them an outsider again, free to ask.
      expect((await remove(admin, club.slug, editor.userId)).status).toBe(204);
      expect(await membership(club.id, editor.userId)).toBeUndefined();
      expect(await count(club.id)).toBe(3);
      const askAgain = await client(editor).send('POST', `/clubs/${club.slug}/join-requests`, {});
      expect(askAgain.status).toBe(201);
      expect(await auditActions(club.id)).toEqual(['club.member.banned', 'club.member.unbanned']);
    });

    it('takes no member changes in a suspended club', async () => {
      const { club, owner, member } = await staffedClub({ status: 'suspended' });
      expect((await setRole(owner, club.slug, member.userId, 'editor')).status).toBe(403);
      expect((await remove(owner, club.slug, member.userId)).status).toBe(403);
    });
  });
});

/** Two admins answering the same request at the same moment, on real connections. */
describe('club join requests under concurrency', () => {
  let pool: pg.Pool;
  let db: Db;
  const users: string[] = [];
  const clubIds: string[] = [];

  beforeAll(() => {
    pool = new pg.Pool({ connectionString: TEST_DATABASE_URL, max: 4 });
    db = createDb(pool);
  });

  afterAll(async () => {
    if (clubIds.length > 0) {
      await db.delete(auditLogs).where(inArray(auditLogs.targetId, clubIds));
      await db.delete(clubs).where(inArray(clubs.id, clubIds));
    }
    if (users.length > 0) await db.delete(user).where(inArray(user.id, users));
    await pool.end();
  });

  it('answers a request once, whoever presses first', async () => {
    const owner = await createPerson(db);
    const admins = [await createPerson(db), await createPerson(db)];
    users.push(owner.userId, ...admins.map((admin) => admin.userId));
    const club = await createTestClub(db, owner, {
      values: { joinPolicy: 'request' },
      members: admins.map((actor) => ({ actor, role: 'admin' as const })),
    });
    clubIds.push(club.id);

    // Several rounds: a race that only sometimes shows would still show.
    for (let round = 1; round <= 5; round += 1) {
      const asker = await createPerson(db);
      users.push(asker.userId);
      const [request] = await db
        .insert(clubJoinRequests)
        .values({ clubId: club.id, userId: asker.userId })
        .returning();
      if (!request) throw new Error('request insert failed');

      const outcomes = await Promise.all(
        [owner, ...admins].map((actor) =>
          reviewJoinRequest(
            db,
            createMemoryRevalidator(),
            testLogger,
            actor,
            club.slug,
            request.id,
            {
              decision: 'approve',
            },
          ).then(
            () => 'approved',
            (error: unknown) => (error as { code?: string }).code ?? String(error),
          ),
        ),
      );
      expect(outcomes.toSorted()).toEqual([
        'CLUB_JOIN_REQUEST_CLOSED',
        'CLUB_JOIN_REQUEST_CLOSED',
        'approved',
      ]);
      const [counted] = await db.select().from(clubs).where(eq(clubs.id, club.id));
      expect(counted?.memberCount).toBe(3 + round);
    }
  });
});
