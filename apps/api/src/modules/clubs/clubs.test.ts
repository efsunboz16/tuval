import type {
  ClubDetail,
  ClubMembersPage,
  ClubsPage,
  ErrorBody,
  Me,
  SearchSummary,
} from '@tuval/shared';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { clubMembers, clubs } from '../../db/schema';
import { createMemoryRevalidator } from '../../lib/revalidate';
import type { Actor } from '../../lib/session';
import { buildTestApp, TEST_APP_URL } from '../../test/app';
import { createPerson, createTestClub, randomWord } from '../../test/clubs';
import { useTestDb } from '../../test/db';

/** Clubs (ROADMAP 6.1): making, reading, changing, handing over and leaving them. */
describe('clubs', () => {
  const testDb = useTestDb();

  function client(actor: Actor | null, options: { requiresApproval?: boolean } = {}) {
    const revalidator = createMemoryRevalidator();
    const app = buildTestApp({
      db: testDb.db,
      revalidator,
      clubs: { requiresApproval: options.requiresApproval ?? false },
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

  const newClub = (name = `Resim Kulübü ${randomWord()}`) => ({
    name,
    schoolName: 'Işıklar Anadolu Lisesi',
    schoolType: 'lise',
    city: 'İzmir',
  });

  describe('POST /clubs', () => {
    it('makes the creator its only member and owner, with a readable slug', async () => {
      const owner = await createPerson(testDb.db);
      const { send, revalidator } = client(owner);
      const res = await send('POST', '/clubs', newClub('Çağdaş Resim Kulübü'));
      expect(res.status).toBe(201);
      const club = (await res.json()) as ClubDetail;
      expect(club).toMatchObject({
        name: 'Çağdaş Resim Kulübü',
        schoolType: 'lise',
        city: 'İzmir',
        description: null,
        visibility: 'public',
        joinPolicy: 'invite_only',
        status: 'active',
        memberCount: 1,
        verified: false,
        viewer: { role: 'owner' },
      });
      expect(club.slug).toMatch(/^cagdas-resim-kulubu-[a-z0-9]{4}$/);
      await Promise.resolve();
      expect(revalidator.tags()).toEqual(
        expect.arrayContaining([`club:${club.slug}`, 'clubs', 'search']),
      );
    });

    it('waits for approval when CLUB_REQUIRES_APPROVAL is on, unlisted until then', async () => {
      const owner = await createPerson(testDb.db);
      const { send, revalidator } = client(owner, { requiresApproval: true });
      const club = (await (await send('POST', '/clubs', newClub())).json()) as ClubDetail;
      expect(club.status).toBe('pending');
      expect(revalidator.events).toEqual([]);

      // Its people run it; nobody else sees it.
      expect((await send('GET', `/clubs/${club.slug}`)).status).toBe(200);
      expect((await client(null).send('GET', `/clubs/${club.slug}`)).status).toBe(404);
      const directory = (await (await client(null).send('GET', '/clubs')).json()) as ClubsPage;
      expect(directory.items.map((item) => item.slug)).not.toContain(club.slug);
    });

    it('needs a verified email address and a session', async () => {
      const unverified = await createPerson(testDb.db, { emailVerified: false });
      const res = await client(unverified).send('POST', '/clubs', newClub());
      expect(res.status).toBe(403);
      expect(await errorCode(res)).toBe('EMAIL_NOT_VERIFIED');
      expect((await client(null).send('POST', '/clubs', newClub())).status).toBe(401);
    });

    it('refuses suspended accounts and invalid input', async () => {
      const suspended = await createPerson(testDb.db, { status: 'suspended' });
      expect((await client(suspended).send('POST', '/clubs', newClub())).status).toBe(403);
      const owner = await createPerson(testDb.db);
      const res = await client(owner).send('POST', '/clubs', { ...newClub(), schoolType: 'kres' });
      expect(res.status).toBe(400);
    });
  });

  describe('GET /clubs/:slug', () => {
    it('shows a public club to visitors, with no role', async () => {
      const owner = await createPerson(testDb.db);
      const club = await createTestClub(testDb.db, owner);
      const res = await client(null).send('GET', `/clubs/${club.slug}`);
      expect(res.status).toBe(200);
      expect(((await res.json()) as ClubDetail).viewer).toEqual({ role: null, joinRequest: null });
    });

    it('keeps private, suspended and deleted clubs to those allowed, else 404', async () => {
      const owner = await createPerson(testDb.db);
      const member = await createPerson(testDb.db);
      const outsider = await createPerson(testDb.db);
      const admin = await createPerson(testDb.db, { platformRole: 'admin' });
      const privateClub = await createTestClub(testDb.db, owner, {
        values: { visibility: 'private' },
        members: [{ actor: member, role: 'member' }],
      });
      const suspended = await createTestClub(testDb.db, owner, { values: { status: 'suspended' } });
      const deleted = await createTestClub(testDb.db, owner, { values: { deletedAt: new Date() } });

      const status = async (actor: Actor | null, slug: string) =>
        (await client(actor).send('GET', `/clubs/${slug}`)).status;
      expect(await status(member, privateClub.slug)).toBe(200);
      expect(await status(admin, privateClub.slug)).toBe(200);
      expect(await status(outsider, privateClub.slug)).toBe(404);
      expect(await status(null, privateClub.slug)).toBe(404);
      expect(await status(owner, suspended.slug)).toBe(200);
      expect(await status(null, suspended.slug)).toBe(404);
      for (const actor of [owner, admin, null]) expect(await status(actor, deleted.slug)).toBe(404);
      expect(await status(null, 'boyle-bir-kulup-yok')).toBe(404);
    });

    it('treats a banned member as an outsider', async () => {
      const owner = await createPerson(testDb.db);
      const banned = await createPerson(testDb.db);
      const club = await createTestClub(testDb.db, owner, {
        values: { visibility: 'private' },
        members: [{ actor: banned, role: 'member' }],
      });
      await testDb.db
        .update(clubMembers)
        .set({ status: 'banned' })
        .where(and(eq(clubMembers.clubId, club.id), eq(clubMembers.userId, banned.userId)));
      expect((await client(banned).send('GET', `/clubs/${club.slug}`)).status).toBe(404);
    });
  });

  describe('PATCH and DELETE /clubs/:slug', () => {
    it('lets admins and the owner change settings; the slug stays', async () => {
      const owner = await createPerson(testDb.db);
      const admin = await createPerson(testDb.db);
      const editor = await createPerson(testDb.db);
      const club = await createTestClub(testDb.db, owner, {
        members: [
          { actor: admin, role: 'admin' },
          { actor: editor, role: 'editor' },
        ],
      });

      const { send, revalidator } = client(admin);
      const res = await send('PATCH', `/clubs/${club.slug}`, {
        name: 'Yeni Ad',
        city: 'Muğla',
        description: '',
      });
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({
        slug: club.slug,
        name: 'Yeni Ad',
        city: 'Muğla',
        description: null,
      });
      expect(revalidator.events).toEqual([{ type: 'club', slug: club.slug, listed: true }]);
      const [row] = await testDb.db.select().from(clubs).where(eq(clubs.id, club.id));
      expect(row).toMatchObject({ cityKey: 'mugla', searchText: 'yeni ad deneme lisesi mugla' });

      const refused = await client(editor).send('PATCH', `/clubs/${club.slug}`, { name: 'Olmaz' });
      expect(refused.status).toBe(403);
      expect(await errorCode(refused)).toBe('FORBIDDEN');
    });

    it('lets only the owner delete it, after which it is gone', async () => {
      const owner = await createPerson(testDb.db);
      const admin = await createPerson(testDb.db);
      const club = await createTestClub(testDb.db, owner, {
        members: [{ actor: admin, role: 'admin' }],
      });
      expect((await client(admin).send('DELETE', `/clubs/${club.slug}`)).status).toBe(403);
      expect((await client(owner).send('DELETE', `/clubs/${club.slug}`)).status).toBe(204);
      expect((await client(owner).send('GET', `/clubs/${club.slug}`)).status).toBe(404);
    });

    it('takes no change while the club is suspended', async () => {
      const owner = await createPerson(testDb.db);
      const club = await createTestClub(testDb.db, owner, { values: { status: 'suspended' } });
      const res = await client(owner).send('PATCH', `/clubs/${club.slug}`, { name: 'Yeni' });
      expect(res.status).toBe(403);
    });
  });

  describe('members, ownership and leaving', () => {
    it('lists members owner first, by role, to members only, without emails', async () => {
      const owner = await createPerson(testDb.db);
      const editor = await createPerson(testDb.db);
      const member = await createPerson(testDb.db);
      const admin = await createPerson(testDb.db);
      const club = await createTestClub(testDb.db, owner, {
        members: [
          { actor: member, role: 'member' },
          { actor: editor, role: 'editor' },
          { actor: admin, role: 'admin' },
        ],
      });

      const ids: string[] = [];
      let cursor: string | null = null;
      do {
        const path: string = `/clubs/${club.slug}/members?limit=3${cursor ? `&cursor=${cursor}` : ''}`;
        const res = await client(member).send('GET', path);
        expect(res.status).toBe(200);
        const page = (await res.json()) as ClubMembersPage;
        ids.push(...page.items.map((item) => item.userId));
        expect(JSON.stringify(page)).not.toContain('@example.com');
        cursor = page.nextCursor;
      } while (cursor);
      expect(ids).toEqual([owner.userId, admin.userId, editor.userId, member.userId]);

      expect((await client(null).send('GET', `/clubs/${club.slug}/members`)).status).toBe(401);
      const outsider = await createPerson(testDb.db);
      expect((await client(outsider).send('GET', `/clubs/${club.slug}/members`)).status).toBe(403);
    });

    it('hands the club to an active member: one owner, the old one an admin', async () => {
      const owner = await createPerson(testDb.db);
      const next = await createPerson(testDb.db);
      const club = await createTestClub(testDb.db, owner, {
        members: [{ actor: next, role: 'member' }],
      });

      const res = await client(owner).send('POST', `/clubs/${club.slug}/transfer-ownership`, {
        toUserId: next.userId,
      });
      expect(res.status).toBe(204);
      const roles = await testDb.db
        .select({ userId: clubMembers.userId, role: clubMembers.role })
        .from(clubMembers)
        .where(eq(clubMembers.clubId, club.id));
      expect(roles).toEqual(
        expect.arrayContaining([
          { userId: owner.userId, role: 'admin' },
          { userId: next.userId, role: 'owner' },
        ]),
      );
      // The old owner may no longer hand it on.
      const again = await client(owner).send('POST', `/clubs/${club.slug}/transfer-ownership`, {
        toUserId: owner.userId,
      });
      expect(again.status).toBe(403);
    });

    it('refuses handing over to outsiders, banned or suspended members, or oneself', async () => {
      const owner = await createPerson(testDb.db);
      const outsider = await createPerson(testDb.db);
      const suspended = await createPerson(testDb.db, { status: 'suspended' });
      const club = await createTestClub(testDb.db, owner, {
        members: [{ actor: suspended, role: 'admin' }],
      });
      for (const target of [outsider, suspended, owner]) {
        const res = await client(owner).send('POST', `/clubs/${club.slug}/transfer-ownership`, {
          toUserId: target.userId,
        });
        expect(res.status).toBe(400);
        expect(await errorCode(res)).toBe('CLUB_TRANSFER_TARGET_INVALID');
      }
    });

    it('a second owner cannot exist, even written directly', async () => {
      const owner = await createPerson(testDb.db);
      const other = await createPerson(testDb.db);
      const club = await createTestClub(testDb.db, owner);
      await expect(
        testDb.db
          .insert(clubMembers)
          .values({ clubId: club.id, userId: other.userId, role: 'owner' }),
      ).rejects.toThrow();
    });

    it('lets members leave, counted out, and asks the owner to hand over first', async () => {
      const owner = await createPerson(testDb.db);
      const member = await createPerson(testDb.db);
      const club = await createTestClub(testDb.db, owner, {
        members: [{ actor: member, role: 'editor' }],
      });

      expect((await client(member).send('POST', `/clubs/${club.slug}/leave`)).status).toBe(204);
      const detail = (await (
        await client(member).send('GET', `/clubs/${club.slug}`)
      ).json()) as ClubDetail;
      expect(detail).toMatchObject({ memberCount: 1, viewer: { role: null } });
      // Not a member any more.
      expect((await client(member).send('POST', `/clubs/${club.slug}/leave`)).status).toBe(403);

      const res = await client(owner).send('POST', `/clubs/${club.slug}/leave`);
      expect(res.status).toBe(409);
      expect(await errorCode(res)).toBe('CLUB_OWNER_MUST_TRANSFER');
    });
  });

  describe('the directory, search and /me', () => {
    it('lists active public clubs by name, filtered by text, city and school type', async () => {
      const owner = await createPerson(testDb.db);
      const word = randomWord();
      const make = (name: string, values = {}) =>
        createTestClub(testDb.db, owner, {
          values: {
            name,
            searchText: `${name.toLocaleLowerCase('tr-TR')} ${word}`,
            ...values,
          },
        });
      await make('B Kulübü');
      await make('A Kulübü', { city: 'Muğla', cityKey: 'mugla', schoolType: 'universite' });
      await make('C Kulübü', { visibility: 'private' });
      await make('D Kulübü', { status: 'pending' });
      await make('E Kulübü', { deletedAt: new Date() });

      const names = async (query: string) =>
        (
          (await (await client(null).send('GET', `/clubs?q=${word}${query}`)).json()) as ClubsPage
        ).items.map((item) => item.name);
      expect(await names('')).toEqual(['A Kulübü', 'B Kulübü']);
      expect(await names('&city=MUĞLA')).toEqual(['A Kulübü']);
      expect(await names('&schoolType=lise')).toEqual(['B Kulübü']);

      const first = (await (
        await client(null).send('GET', `/clubs?q=${word}&limit=1`)
      ).json()) as ClubsPage;
      expect(first.items.map((item) => item.name)).toEqual(['A Kulübü']);
      const second = (await (
        await client(null).send('GET', `/clubs?q=${word}&limit=1&cursor=${first.nextCursor}`)
      ).json()) as ClubsPage;
      expect(second).toMatchObject({ items: [{ name: 'B Kulübü' }], nextCursor: null });
    });

    it('finds listed clubs in search, and lists one’s clubs in /me', async () => {
      const owner = await createPerson(testDb.db);
      const word = randomWord();
      const club = await createTestClub(testDb.db, owner, {
        values: { searchText: `kulup ${word}` },
      });
      await createTestClub(testDb.db, owner, {
        values: { searchText: `gizli ${word}`, visibility: 'private' },
      });

      const summary = (await (
        await client(null).send('GET', `/search?q=${word}`)
      ).json()) as SearchSummary;
      expect(summary.clubs).toEqual({
        items: [
          {
            slug: club.slug,
            name: club.name,
            schoolName: 'Deneme Lisesi',
            city: 'İzmir',
            logoUrl: null,
          },
        ],
        total: 1,
      });

      const me = (await (await client(owner).send('GET', '/me')).json()) as Me;
      expect(me.clubs).toHaveLength(2);
      expect(me.clubs).toContainEqual({ slug: club.slug, name: club.name, role: 'owner' });
    });
  });
});
