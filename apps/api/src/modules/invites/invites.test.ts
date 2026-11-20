import type {
  ClubDetail,
  ClubInvite,
  ClubInvites,
  ErrorBody,
  InviteAccepted,
  InvitePreview,
} from '@tuval/shared';
import { and, eq, inArray } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDb, type Db } from '../../db/client';
import { auditLogs, clubInvites, clubMembers, clubs, user } from '../../db/schema';
import { createMemoryRevalidator } from '../../lib/revalidate';
import type { Actor } from '../../lib/session';
import { buildTestApp, TEST_APP_URL, testLogger } from '../../test/app';
import { createPerson, createTestClub } from '../../test/clubs';
import { TEST_DATABASE_URL } from '../../test/config';
import { useTestDb } from '../../test/db';
import { acceptInvite, newInviteToken } from './service';

/** Invite links (ROADMAP 6.3, ARCHITECTURE.md §8.4). */
describe('club invites', () => {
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

  async function clubWithAdmins() {
    const owner = await createPerson(testDb.db);
    const admin = await createPerson(testDb.db);
    const editor = await createPerson(testDb.db);
    const member = await createPerson(testDb.db);
    const club = await createTestClub(testDb.db, owner, {
      members: [
        { actor: admin, role: 'admin' },
        { actor: editor, role: 'editor' },
        { actor: member, role: 'member' },
      ],
    });
    return { club, owner, admin, editor, member };
  }

  async function makeInvite(actor: Actor, slug: string, body: Record<string, unknown> = {}) {
    const res = await client(actor).send('POST', `/clubs/${slug}/invites`, body);
    expect(res.status).toBe(201);
    return (await res.json()) as ClubInvite;
  }

  describe('tokens', () => {
    it('are 22 base62 characters and do not repeat', () => {
      const tokens = new Set(Array.from({ length: 500 }, newInviteToken));
      expect(tokens.size).toBe(500);
      for (const token of tokens) expect(token).toMatch(/^[0-9A-Za-z]{22}$/);
    });
  });

  describe('managing links', () => {
    it('lets the club’s admins and owner make, list and revoke links', async () => {
      const { club, owner, admin } = await clubWithAdmins();
      const now = Date.now();
      const invite = await makeInvite(admin, club.slug, {
        label: '  2026 Güz dönemi ',
        grantsRole: 'editor',
        expiresInDays: 30,
        maxUses: 25,
      });
      expect(invite).toMatchObject({
        label: '2026 Güz dönemi',
        grantsRole: 'editor',
        maxUses: 25,
        useCount: 0,
        revokedAt: null,
        state: 'active',
      });
      const days = (Date.parse(invite.expiresAt ?? '') - now) / 86_400_000;
      expect(days).toBeGreaterThan(29.9);
      expect(days).toBeLessThan(30.1);

      // Defaults: a member's link for a week, with no limit.
      const plain = await makeInvite(owner, club.slug);
      expect(plain).toMatchObject({ label: null, grantsRole: 'member', maxUses: null });
      const forever = await makeInvite(owner, club.slug, { expiresInDays: null });
      expect(forever.expiresAt).toBeNull();

      const list = (await (
        await client(owner).send('GET', `/clubs/${club.slug}/invites`)
      ).json()) as ClubInvites;
      expect(list.items.map((item) => item.id)).toEqual([forever.id, plain.id, invite.id]);

      const revoke = await client(admin).send('DELETE', `/clubs/${club.slug}/invites/${invite.id}`);
      expect(revoke.status).toBe(200);
      const revoked = (await revoke.json()) as ClubInvite;
      expect(revoked.state).toBe('revoked');
      // Again: no change, the first time stays.
      const again = (await (
        await client(owner).send('DELETE', `/clubs/${club.slug}/invites/${invite.id}`)
      ).json()) as ClubInvite;
      expect(again.revokedAt).toBe(revoked.revokedAt);
    });

    it('is for the club’s admins and owner only', async () => {
      const { club, owner, editor, member } = await clubWithAdmins();
      const outsider = await createPerson(testDb.db);
      const invite = await makeInvite(owner, club.slug);
      for (const actor of [editor, member, outsider]) {
        expect((await client(actor).send('GET', `/clubs/${club.slug}/invites`)).status).toBe(403);
        expect((await client(actor).send('POST', `/clubs/${club.slug}/invites`, {})).status).toBe(
          403,
        );
        expect(
          (await client(actor).send('DELETE', `/clubs/${club.slug}/invites/${invite.id}`)).status,
        ).toBe(403);
      }
      expect((await client(null).send('GET', `/clubs/${club.slug}/invites`)).status).toBe(401);
      expect((await client(null).send('POST', `/clubs/${club.slug}/invites`, {})).status).toBe(401);
    });

    it('hides a private club’s links from outsiders, refuses bad input and other clubs’ links', async () => {
      const owner = await createPerson(testDb.db);
      const outsider = await createPerson(testDb.db);
      const hidden = await createTestClub(testDb.db, owner, { values: { visibility: 'private' } });
      expect((await client(outsider).send('GET', `/clubs/${hidden.slug}/invites`)).status).toBe(
        404,
      );

      const other = await createTestClub(testDb.db, owner);
      const invite = await makeInvite(owner, hidden.slug);
      const res = await client(owner).send('DELETE', `/clubs/${other.slug}/invites/${invite.id}`);
      expect(res.status).toBe(404);

      for (const body of [
        { grantsRole: 'admin' },
        { grantsRole: 'owner' },
        { expiresInDays: 3 },
        { maxUses: 0 },
        { maxUses: 1001 },
        { label: 'x'.repeat(81) },
      ]) {
        const bad = await client(owner).send('POST', `/clubs/${hidden.slug}/invites`, body);
        expect(bad.status, JSON.stringify(body)).toBe(400);
      }
    });

    it('takes no new links in a suspended club', async () => {
      const owner = await createPerson(testDb.db);
      const club = await createTestClub(testDb.db, owner, { values: { status: 'suspended' } });
      expect((await client(owner).send('POST', `/clubs/${club.slug}/invites`, {})).status).toBe(
        403,
      );
    });
  });

  describe('GET /invites/:token', () => {
    it('shows anyone the club behind the link, a private one too', async () => {
      const owner = await createPerson(testDb.db);
      const club = await createTestClub(testDb.db, owner, {
        values: { visibility: 'private', status: 'pending' },
      });
      const invite = await makeInvite(owner, club.slug, { grantsRole: 'editor' });

      const res = await client(null).send('GET', `/invites/${invite.token}`);
      expect(res.status).toBe(200);
      const preview = (await res.json()) as InvitePreview;
      expect(preview).toMatchObject({
        club: { slug: club.slug, name: club.name, memberCount: 1 },
        grantsRole: 'editor',
        state: 'active',
        viewer: { role: null },
      });
      expect(Object.keys(preview).toSorted()).toEqual(['club', 'grantsRole', 'state', 'viewer']);
      // The token is never in the preview.
      expect(JSON.stringify(preview)).not.toContain(invite.token);
      const mine = (await (
        await client(owner).send('GET', `/invites/${invite.token}`)
      ).json()) as InvitePreview;
      expect(mine.viewer.role).toBe('owner');
    });

    it('says when a link no longer works, and 404s for unknown links and gone clubs', async () => {
      const owner = await createPerson(testDb.db);
      const club = await createTestClub(testDb.db, owner);
      const revoked = await makeInvite(owner, club.slug);
      await client(owner).send('DELETE', `/clubs/${club.slug}/invites/${revoked.id}`);
      const state = async (token: string) =>
        ((await (await client(null).send('GET', `/invites/${token}`)).json()) as InvitePreview)
          .state;
      expect(await state(revoked.token)).toBe('revoked');

      const old = await makeInvite(owner, club.slug, { expiresInDays: 1 });
      await testDb.db
        .update(clubInvites)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(clubInvites.id, old.id));
      expect(await state(old.token)).toBe('expired');

      const used = await makeInvite(owner, club.slug, { maxUses: 2 });
      await testDb.db.update(clubInvites).set({ useCount: 2 }).where(eq(clubInvites.id, used.id));
      expect(await state(used.token)).toBe('exhausted');

      expect((await client(null).send('GET', `/invites/${newInviteToken()}`)).status).toBe(404);
      expect((await client(null).send('GET', '/invites/kisa')).status).toBe(400);
      for (const values of [{ status: 'suspended' as const }, { deletedAt: new Date() }]) {
        const gone = await createTestClub(testDb.db, owner);
        const invite = await makeInvite(owner, gone.slug);
        await testDb.db.update(clubs).set(values).where(eq(clubs.id, gone.id));
        expect((await client(null).send('GET', `/invites/${invite.token}`)).status).toBe(404);
      }
    });
  });

  describe('POST /invites/:token/accept', () => {
    it('makes a member in the link’s role, counts the use and the member, and logs it', async () => {
      const owner = await createPerson(testDb.db);
      const club = await createTestClub(testDb.db, owner, { values: { visibility: 'private' } });
      const invite = await makeInvite(owner, club.slug, { grantsRole: 'editor', maxUses: 5 });
      const joiner = await createPerson(testDb.db);

      const { send, revalidator } = client(joiner);
      const res = await send('POST', `/invites/${invite.token}/accept`);
      expect(res.status).toBe(200);
      expect((await res.json()) as InviteAccepted).toEqual({ slug: club.slug, role: 'editor' });

      const detail = (await (await send('GET', `/clubs/${club.slug}`)).json()) as ClubDetail;
      expect(detail).toMatchObject({ memberCount: 2, viewer: { role: 'editor' } });
      const [membership] = await testDb.db
        .select()
        .from(clubMembers)
        .where(and(eq(clubMembers.clubId, club.id), eq(clubMembers.userId, joiner.userId)));
      expect(membership?.inviteId).toBe(invite.id);
      const [row] = await testDb.db.select().from(clubInvites).where(eq(clubInvites.id, invite.id));
      expect(row?.useCount).toBe(1);
      const logs = await testDb.db.select().from(auditLogs).where(eq(auditLogs.targetId, club.id));
      expect(logs).toEqual([
        expect.objectContaining({
          actorId: joiner.userId,
          action: 'club.member.joined',
          targetType: 'club',
          meta: { inviteId: invite.id, role: 'editor' },
        }),
      ]);
      await Promise.resolve();
      expect(revalidator.tags()).toContain(`club:${club.slug}`);
    });

    it('refuses links that no longer work, members, banned people and visitors', async () => {
      const owner = await createPerson(testDb.db);
      const club = await createTestClub(testDb.db, owner);
      const accept = async (actor: Actor | null, token: string) =>
        client(actor).send('POST', `/invites/${token}/accept`);

      const revoked = await makeInvite(owner, club.slug);
      await client(owner).send('DELETE', `/clubs/${club.slug}/invites/${revoked.id}`);
      const someone = await createPerson(testDb.db);
      let res = await accept(someone, revoked.token);
      expect([res.status, await errorCode(res)]).toEqual([410, 'CLUB_INVITE_REVOKED']);

      const old = await makeInvite(owner, club.slug);
      await testDb.db
        .update(clubInvites)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(clubInvites.id, old.id));
      res = await accept(someone, old.token);
      expect([res.status, await errorCode(res)]).toEqual([410, 'CLUB_INVITE_EXPIRED']);

      const once = await makeInvite(owner, club.slug, { maxUses: 1 });
      expect((await accept(someone, once.token)).status).toBe(200);
      res = await accept(await createPerson(testDb.db), once.token);
      expect([res.status, await errorCode(res)]).toEqual([410, 'CLUB_INVITE_EXHAUSTED']);

      const open = await makeInvite(owner, club.slug);
      res = await accept(someone, open.token);
      expect([res.status, await errorCode(res)]).toEqual([409, 'CLUB_ALREADY_MEMBER']);
      res = await accept(owner, open.token);
      expect(await errorCode(res)).toBe('CLUB_ALREADY_MEMBER');

      const banned = await createPerson(testDb.db);
      await testDb.db
        .insert(clubMembers)
        .values({ clubId: club.id, userId: banned.userId, role: 'member', status: 'banned' });
      res = await accept(banned, open.token);
      expect([res.status, await errorCode(res)]).toEqual([403, 'CLUB_MEMBER_BANNED']);

      expect((await accept(null, open.token)).status).toBe(401);
      const suspended = await createPerson(testDb.db, { status: 'suspended' });
      expect((await accept(suspended, open.token)).status).toBe(403);
      expect((await accept(someone, newInviteToken())).status).toBe(404);

      const [counted] = await testDb.db.select().from(clubs).where(eq(clubs.id, club.id));
      expect(counted?.memberCount).toBe(2);
    });

    it('takes no one into a suspended club', async () => {
      const owner = await createPerson(testDb.db);
      const club = await createTestClub(testDb.db, owner);
      const invite = await makeInvite(owner, club.slug);
      await testDb.db.update(clubs).set({ status: 'suspended' }).where(eq(clubs.id, club.id));
      const res = await client(await createPerson(testDb.db)).send(
        'POST',
        `/invites/${invite.token}/accept`,
      );
      expect(res.status).toBe(404);
    });
  });
});

/**
 * The lock in §8.4, for real: separate connections with committed rows, so the two
 * transactions truly race. Everything made here is deleted afterwards.
 */
describe('club invites under concurrency', () => {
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
      await db.delete(auditLogs).where(inArray(auditLogs.targetId, clubIds));
      await db.delete(clubs).where(inArray(clubs.id, clubIds));
    }
    if (users.length > 0) await db.delete(user).where(inArray(user.id, users));
    await pool.end();
  });

  async function setup(maxUses: number | null) {
    const owner = await createPerson(db);
    users.push(owner.userId);
    const club = await createTestClub(db, owner);
    clubIds.push(club.id);
    const [invite] = await db
      .insert(clubInvites)
      .values({ clubId: club.id, token: newInviteToken(), grantsRole: 'member', maxUses })
      .returning();
    if (!invite) throw new Error('invite insert failed');
    return { club, invite };
  }

  async function person() {
    const actor = await createPerson(db);
    users.push(actor.userId);
    return actor;
  }

  const accept = (actor: Actor, token: string) =>
    acceptInvite(db, createMemoryRevalidator(), testLogger, actor, token).then(
      () => 'joined' as const,
      (error: unknown) => (error as { code?: string }).code ?? String(error),
    );

  it('lets only one of two people take a one-use link at the same time', async () => {
    const { club, invite } = await setup(1);
    const [first, second] = [await person(), await person()];

    const outcomes = await Promise.all([accept(first, invite.token), accept(second, invite.token)]);
    expect(outcomes.toSorted()).toEqual(['CLUB_INVITE_EXHAUSTED', 'joined']);

    const [row] = await db.select().from(clubInvites).where(eq(clubInvites.id, invite.id));
    expect(row?.useCount).toBe(1);
    const [counted] = await db.select().from(clubs).where(eq(clubs.id, club.id));
    expect(counted?.memberCount).toBe(2);
  });

  it('makes one membership when the same person accepts twice at once', async () => {
    const { club, invite } = await setup(null);
    const joiner = await person();

    const outcomes = await Promise.all([
      accept(joiner, invite.token),
      accept(joiner, invite.token),
    ]);
    expect(outcomes.toSorted()).toEqual(['CLUB_ALREADY_MEMBER', 'joined']);

    const rows = await db
      .select()
      .from(clubMembers)
      .where(and(eq(clubMembers.clubId, club.id), eq(clubMembers.userId, joiner.userId)));
    expect(rows).toHaveLength(1);
    const [counted] = await db.select().from(clubs).where(eq(clubs.id, club.id));
    expect(counted?.memberCount).toBe(2);
  });

  it('never lets more people in than a link allows', async () => {
    const { club, invite } = await setup(3);
    const people = await Promise.all(Array.from({ length: 6 }, person));
    const outcomes = await Promise.all(people.map((actor) => accept(actor, invite.token)));
    expect(outcomes.filter((outcome) => outcome === 'joined')).toHaveLength(3);
    expect(outcomes.filter((outcome) => outcome === 'CLUB_INVITE_EXHAUSTED')).toHaveLength(3);
    const [counted] = await db.select().from(clubs).where(eq(clubs.id, club.id));
    expect(counted?.memberCount).toBe(4);
  });
});
