import type {
  AdminClubsPage,
  AdminFeatured,
  AdminReportsPage,
  AdminSummary,
  AdminUsersPage,
  AuditLogsPage,
  ErrorBody,
  Notification,
  ReportReceipt,
} from '@tuval/shared';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { artworkAssets, artworks, auditLogs, clubs, posts, reports, user } from '../../db/schema';
import { createMemoryRevalidator } from '../../lib/revalidate';
import type { Actor } from '../../lib/session';
import { buildTestApp, TEST_APP_URL } from '../../test/app';
import { createPerson, createTestClub, randomWord } from '../../test/clubs';
import { useTestDb } from '../../test/db';
import { createMemoryJobQueue } from '../../test/jobs';
import { insertPost } from '../posts/repository';
import { setPlatformRole } from './repository';

const SHA = 'a'.repeat(64);

/** Reports and the platform panel (ROADMAP 6.9). */
describe('reports and /admin', () => {
  const testDb = useTestDb();

  function client(actor: Actor | null) {
    const revalidator = createMemoryRevalidator();
    const jobs = createMemoryJobQueue();
    const app = buildTestApp({
      db: testDb.db,
      revalidator,
      jobs,
      getSession: () => Promise.resolve(actor),
    });
    const send = (method: string, path: string, body?: unknown) =>
      app.request(`/api/v1${path}`, {
        method,
        headers: { 'content-type': 'application/json', origin: TEST_APP_URL },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    return { send, revalidator, jobs };
  }

  const errorCode = async (res: Response) => ((await res.json()) as ErrorBody).error.code;

  const platformAdmin = () => createPerson(testDb.db, { platformRole: 'admin' });

  async function work(owner: Actor, visibility: 'private' | 'profile' | 'public' = 'public') {
    const title = `Eser ${randomWord()}`;
    const [row] = await testDb.db
      .insert(artworks)
      .values({
        ownerId: owner.userId,
        title,
        slug: `eser-${randomWord()}-k3f9`,
        medium: 'suluboya',
        visibility,
        publicConsentAt: visibility === 'public' ? new Date() : null,
        status: 'ready',
        position: 'a0',
        aspectRatio: 0.75,
        searchText: title.toLowerCase(),
        publishedAt: new Date(),
      })
      .returning();
    if (!row) throw new Error('artwork insert failed');
    await testDb.db.insert(artworkAssets).values({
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

  async function post(clubId: string, author: Actor) {
    return insertPost(testDb.db, {
      clubId,
      authorId: author.userId,
      type: 'news',
      title: `Haber ${randomWord()}`,
      slug: `haber-${randomWord()}`,
      excerpt: null,
      content: { type: 'doc', content: [] },
      contentHtml: '<p>Metin</p>',
      visibility: 'public',
      status: 'published',
      publishedAt: new Date(Date.now() - 60_000),
    });
  }

  async function report(actor: Actor, body: unknown) {
    return client(actor).send('POST', '/reports', body);
  }

  describe('POST /reports', () => {
    it('files a report on what one can see; again returns the same open report', async () => {
      const artist = await createPerson(testDb.db);
      const reporter = await createPerson(testDb.db);
      const artwork = await work(artist);

      const first = await report(reporter, {
        targetType: 'artwork',
        ref: artwork.id,
        reason: 'telif',
        note: '  Benim çizimim.  ',
      });
      expect(first.status).toBe(201);
      const receipt = (await first.json()) as ReportReceipt;
      expect(receipt.status).toBe('open');

      const again = await report(reporter, {
        targetType: 'artwork',
        ref: artwork.id,
        reason: 'spam',
      });
      expect(again.status).toBe(201);
      expect(((await again.json()) as ReportReceipt).id).toBe(receipt.id);

      const rows = await testDb.db.select().from(reports).where(eq(reports.targetId, artwork.id));
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        reason: 'telif',
        note: 'Benim çizimim.',
        targetType: 'artwork',
      });
    });

    it('names people by username, posts and clubs by slug', async () => {
      const owner = await createPerson(testDb.db);
      const reporter = await createPerson(testDb.db);
      const club = await createTestClub(testDb.db, owner);
      const news = await post(club.id, owner);

      for (const body of [
        { targetType: 'user', ref: owner.username, reason: 'taciz' },
        { targetType: 'club', ref: club.slug, reason: 'uygunsuz' },
        { targetType: 'post', ref: news.slug, reason: 'diger' },
      ]) {
        expect((await report(reporter, body)).status, body.targetType).toBe(201);
      }
      const rows = await testDb.db
        .select()
        .from(reports)
        .where(eq(reports.reporterId, reporter.userId));
      expect(new Set(rows.map((row) => row.targetId))).toEqual(
        new Set([owner.userId, club.id, news.id]),
      );
    });

    it('needs a session, refuses one’s own content and hides what one cannot see', async () => {
      const artist = await createPerson(testDb.db);
      const other = await createPerson(testDb.db);
      const hidden = await work(artist, 'private');
      const shown = await work(artist);

      const signedOut = await client(null).send('POST', '/reports', {
        targetType: 'artwork',
        ref: shown.id,
        reason: 'spam',
      });
      expect(signedOut.status).toBe(401);

      const own = await report(artist, { targetType: 'artwork', ref: shown.id, reason: 'spam' });
      expect(own.status).toBe(400);
      expect(await errorCode(own)).toBe('REPORT_OWN_TARGET');

      const unseen = await report(other, { targetType: 'artwork', ref: hidden.id, reason: 'spam' });
      expect(unseen.status).toBe(404);

      const bad = await report(other, { targetType: 'artwork', ref: shown.id, reason: 'neden' });
      expect(bad.status).toBe(400);
    });

    it('is closed to suspended accounts', async () => {
      const artist = await createPerson(testDb.db);
      const suspended = await createPerson(testDb.db, { status: 'suspended' });
      const shown = await work(artist);
      const res = await report(suspended, { targetType: 'artwork', ref: shown.id, reason: 'spam' });
      expect(res.status).toBe(403);
    });
  });

  describe('who opens the panel', () => {
    it('is platform admins only; platform editors reach the seçki', async () => {
      const plain = await createPerson(testDb.db);
      const editor = await createPerson(testDb.db, { platformRole: 'editor' });
      const admin = await platformAdmin();

      for (const path of [
        '/admin/summary',
        '/admin/reports',
        '/admin/clubs',
        '/admin/users',
        '/admin/audit-logs',
      ]) {
        expect((await client(null).send('GET', path)).status, path).toBe(401);
        expect((await client(plain).send('GET', path)).status, path).toBe(403);
        expect((await client(editor).send('GET', path)).status, path).toBe(403);
        expect((await client(admin).send('GET', path)).status, path).toBe(200);
      }
      expect((await client(plain).send('GET', '/admin/featured')).status).toBe(403);
      expect((await client(editor).send('GET', '/admin/featured')).status).toBe(200);
    });
  });

  describe('answering reports', () => {
    it('lists open reports oldest first with their target, answers them and tells the reporter', async () => {
      const artist = await createPerson(testDb.db, { name: 'Ressam Deneme' });
      const reporter = await createPerson(testDb.db);
      const admin = await platformAdmin();
      const artwork = await work(artist);
      await report(reporter, {
        targetType: 'artwork',
        ref: artwork.id,
        reason: 'telif',
        note: 'Kopya',
      });

      const { send } = client(admin);
      const summary = (await (await send('GET', '/admin/summary')).json()) as AdminSummary;
      expect(summary.openReports).toBeGreaterThanOrEqual(1);

      let page = (await (await send('GET', '/admin/reports')).json()) as AdminReportsPage;
      const mine = page.items.find((item) => item.target.id === artwork.id);
      expect(mine).toMatchObject({
        reason: 'telif',
        note: 'Kopya',
        status: 'open',
        reporter: { userId: reporter.userId, username: reporter.username },
        target: {
          type: 'artwork',
          title: artwork.title,
          slug: artwork.slug,
          removed: false,
          owner: { userId: artist.userId, username: artist.username, status: 'active' },
        },
      });
      expect(JSON.stringify(page)).not.toContain('@example.com');

      const id = mine?.id ?? '';
      const answered = await send('PATCH', `/admin/reports/${id}`, {
        decision: 'rejected',
        resolution: 'Kurallara uygun.',
      });
      expect(answered.status).toBe(204);
      const twice = await send('PATCH', `/admin/reports/${id}`, { decision: 'resolved' });
      expect(twice.status).toBe(409);
      expect(await errorCode(twice)).toBe('REPORT_CLOSED');

      page = (await (
        await send('GET', '/admin/reports?status=rejected')
      ).json()) as AdminReportsPage;
      expect(page.items.find((item) => item.id === id)).toMatchObject({
        status: 'rejected',
        resolution: 'Kurallara uygun.',
      });

      const inbox = (await (await client(reporter).send('GET', '/notifications')).json()) as {
        items: Notification[];
      };
      expect(inbox.items[0]).toMatchObject({
        type: 'report.resolved',
        payload: { outcome: 'rejected' },
      });
      const [log] = await testDb.db.select().from(auditLogs).where(eq(auditLogs.targetId, id));
      expect(log).toMatchObject({ action: 'report.rejected', actorId: admin.userId });
    });
  });

  describe('taking content down', () => {
    it('removes a work (even one in a competition) and a post, with the files and a log line', async () => {
      const owner = await createPerson(testDb.db);
      const admin = await platformAdmin();
      const club = await createTestClub(testDb.db, owner);
      const artwork = await work(owner);
      const news = await post(club.id, owner);

      const { send, jobs } = client(admin);
      expect((await client(owner).send('DELETE', `/admin/artworks/${artwork.id}`)).status).toBe(
        403,
      );

      expect((await send('DELETE', `/admin/artworks/${artwork.id}`)).status).toBe(204);
      expect(jobs.sent).toContainEqual(
        expect.objectContaining({ name: 'artwork.delete-assets', data: { artworkId: artwork.id } }),
      );
      expect((await send('DELETE', `/admin/artworks/${artwork.id}`)).status).toBe(404);
      expect((await client(null).send('GET', `/artworks/${artwork.id}`)).status).toBe(404);

      expect((await send('DELETE', `/admin/posts/${news.id}`)).status).toBe(204);
      expect((await client(null).send('GET', `/posts/${news.slug}`)).status).toBe(404);

      const actions = (
        await testDb.db.select().from(auditLogs).where(eq(auditLogs.actorId, admin.userId))
      ).map((log) => log.action);
      expect(actions).toEqual(expect.arrayContaining(['artwork.removed', 'post.removed']));
    });
  });

  describe('the seçki', () => {
    it('puts public works and posts in and takes them out; platform editors may', async () => {
      const artist = await createPerson(testDb.db);
      const editor = await createPerson(testDb.db, { platformRole: 'editor' });
      const club = await createTestClub(testDb.db, artist);
      const artwork = await work(artist);
      const shy = await work(artist, 'profile');
      const news = await post(club.id, artist);
      const { send } = client(editor);

      expect(
        (await client(artist).send('PUT', `/admin/artworks/${artwork.id}/feature`)).status,
      ).toBe(403);
      const put = await send('PUT', `/admin/artworks/${artwork.id}/feature`);
      expect(put.status).toBe(200);
      expect(await put.json()).toEqual({ featured: true });
      expect((await send('PUT', `/admin/artworks/${shy.id}/feature`)).status).toBe(400);
      expect((await send('PUT', `/admin/posts/${news.id}/feature`)).status).toBe(200);

      const detail = (await (await client(null).send('GET', `/artworks/${artwork.id}`)).json()) as {
        featured: boolean;
      };
      expect(detail.featured).toBe(true);

      const featured = (await (await send('GET', '/admin/featured')).json()) as AdminFeatured;
      expect(featured.artworks.map((item) => item.id)).toContain(artwork.id);
      expect(featured.posts.map((item) => item.id)).toContain(news.id);

      expect((await send('DELETE', `/admin/artworks/${artwork.id}/feature`)).status).toBe(200);
      const [row] = await testDb.db.select().from(artworks).where(eq(artworks.id, artwork.id));
      expect(row).toMatchObject({ featuredAt: null, featuredBy: null });
      const [postRow] = await testDb.db.select().from(posts).where(eq(posts.id, news.id));
      expect(postRow?.featuredAt).not.toBeNull();

      const actions = (
        await testDb.db.select().from(auditLogs).where(eq(auditLogs.actorId, editor.userId))
      ).map((log) => log.action);
      expect(actions).toEqual(
        expect.arrayContaining(['artwork.featured', 'artwork.unfeatured', 'post.featured']),
      );
    });
  });

  describe('clubs', () => {
    it('approves a pending club into the directory, verifies and suspends it', async () => {
      const owner = await createPerson(testDb.db);
      const admin = await platformAdmin();
      const name = `Onay ${randomWord()}`;
      const club = await createTestClub(testDb.db, owner, {
        values: { status: 'pending', name, searchText: name.toLocaleLowerCase('tr-TR') },
      });
      const { send } = client(admin);

      const pending = (await (
        await send('GET', `/admin/clubs?status=pending&q=${encodeURIComponent(name)}`)
      ).json()) as AdminClubsPage;
      expect(pending.items).toHaveLength(1);
      expect(pending.items[0]).toMatchObject({
        id: club.id,
        status: 'pending',
        verified: false,
        owner: { userId: owner.userId },
      });

      expect((await client(owner).send('POST', `/admin/clubs/${club.id}/approve`)).status).toBe(
        403,
      );
      expect((await send('POST', `/admin/clubs/${club.id}/approve`)).status).toBe(204);
      const again = await send('POST', `/admin/clubs/${club.id}/approve`);
      expect(again.status).toBe(409);
      expect(await errorCode(again)).toBe('CLUB_STATUS_CONFLICT');
      expect((await client(null).send('GET', `/clubs/${club.slug}`)).status).toBe(200);

      expect((await send('POST', `/admin/clubs/${club.id}/verify`)).status).toBe(204);
      expect((await send('POST', `/admin/clubs/${club.id}/suspend`)).status).toBe(204);
      const [row] = await testDb.db.select().from(clubs).where(eq(clubs.id, club.id));
      expect(row?.status).toBe('suspended');
      expect(row?.verifiedAt).not.toBeNull();
      expect((await client(null).send('GET', `/clubs/${club.slug}`)).status).toBe(404);
      expect((await send('POST', `/admin/clubs/${club.id}/unsuspend`)).status).toBe(204);

      const logs = (await (
        await send('GET', '/admin/audit-logs?targetType=club')
      ).json()) as AuditLogsPage;
      const ours = logs.items
        .filter((item) => item.targetId === club.id)
        .map((item) => item.action);
      expect(ours).toEqual([
        'club.unsuspended',
        'club.suspended',
        'club.verified',
        'club.approved',
      ]);
      expect(logs.items.find((item) => item.targetId === club.id)).toMatchObject({
        targetTitle: name,
        targetSlug: club.slug,
        actor: { userId: admin.userId },
      });
    });
  });

  describe('accounts', () => {
    it('suspends an account (its works leave public pages) and lifts it; never an admin', async () => {
      const artist = await createPerson(testDb.db);
      const admin = await platformAdmin();
      const otherAdmin = await platformAdmin();
      const artwork = await work(artist);
      const { send } = client(admin);

      const found = (await (
        await send('GET', `/admin/users?q=${encodeURIComponent(artist.username)}`)
      ).json()) as AdminUsersPage;
      expect(found.items.map((item) => item.userId)).toEqual([artist.userId]);
      expect(JSON.stringify(found)).not.toContain('@example.com');

      expect((await send('POST', `/admin/users/${artist.userId}/suspend`)).status).toBe(204);
      const [row] = await testDb.db.select().from(user).where(eq(user.id, artist.userId));
      expect(row?.status).toBe('suspended');
      expect((await client(null).send('GET', `/artworks/${artwork.id}`)).status).toBe(404);
      expect((await send('POST', `/admin/users/${artist.userId}/suspend`)).status).toBe(409);
      expect((await send('POST', `/admin/users/${artist.userId}/unsuspend`)).status).toBe(204);
      expect((await client(null).send('GET', `/artworks/${artwork.id}`)).status).toBe(200);

      for (const target of [admin, otherAdmin]) {
        const res = await send('POST', `/admin/users/${target.userId}/suspend`);
        expect(res.status).toBe(403);
        expect(await errorCode(res)).toBe('ADMIN_TARGET_PROTECTED');
      }
    });

    it('changes platform roles from the CLI with an audit line and no actor', async () => {
      const person = await createPerson(testDb.db);
      await setPlatformRole(testDb.db, person.userId, 'admin', { via: 'cli' });
      const [row] = await testDb.db.select().from(user).where(eq(user.id, person.userId));
      expect(row?.platformRole).toBe('admin');
      const [log] = await testDb.db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.targetId, person.userId));
      expect(log).toMatchObject({
        action: 'user.role_changed',
        actorId: null,
        meta: { from: 'user', to: 'admin', via: 'cli' },
      });
    });
  });
});
