import {
  defaultPortfolio,
  positionBetween,
  type AccountDeletionState,
  type ErrorBody,
  type Me,
  type OwnArtworksPage,
  type OwnPortfolio,
  type PortfolioData,
} from '@tuval/shared';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { artworks, user } from '../../db/schema';
import type { Actor } from '../../lib/session';
import { buildTestApp, testActor } from '../../test/app';
import { useTestDb } from '../../test/db';
import { createMemoryStorage } from '../../test/storage';
import { insertArtwork } from '../artworks/repository';
import { ensureProfile } from './service';

const consents = { acceptTerms: true as const, acceptPrivacy: true as const, isMinor: false };
const JSON_HEADERS = { 'content-type': 'application/json' };

/** The panel's endpoints (ROADMAP 4.8): own works, portfolio settings, deletion requests. */
describe('panel endpoints', () => {
  const testDb = useTestDb();

  /** Random names: test files run in parallel transactions (see artworks.test.ts). */
  async function createArtist(): Promise<Actor & { username: string }> {
    const suffix = Array.from({ length: 8 }, () =>
      String.fromCharCode(97 + Math.floor(Math.random() * 26)),
    ).join('');
    const name = `Ressam ${suffix}`;
    const email = `${crypto.randomUUID()}@example.com`;
    const [row] = await testDb.db.insert(user).values({ name, email }).returning();
    if (!row) throw new Error('user insert failed');
    const profile = await ensureProfile(testDb.db, { userId: row.id, name, consents });
    return { ...testActor({ userId: row.id, name, email }), username: profile.username };
  }

  let last: string | null = null;
  async function addArtwork(
    owner: Actor,
    title: string,
    options: {
      visibility?: 'private' | 'profile' | 'public';
      status?: 'draft' | 'uploading' | 'processing' | 'ready' | 'failed';
    } = {},
  ) {
    last = positionBetween(last, null);
    return insertArtwork(testDb.db, {
      ownerId: owner.userId,
      title,
      slug: `${title.toLowerCase().replace(/\W+/g, '-')}-ab12`,
      medium: 'suluboya',
      visibility: options.visibility ?? 'profile',
      status: options.status ?? 'ready',
      position: last,
      aspectRatio: 0.75,
      searchText: title,
    });
  }

  const app = (viewer: Actor | null) =>
    buildTestApp({
      db: testDb.db,
      storage: createMemoryStorage(),
      getSession: () => Promise.resolve(viewer),
    });
  const send = (viewer: Actor | null, method: string, path: string, body?: unknown) =>
    app(viewer).request(`/api/v1${path}`, {
      method,
      headers: JSON_HEADERS,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  describe('GET /me/artworks', () => {
    it('lists every work of mine in portfolio order, private and unfinished ones too', async () => {
      const artist = await createArtist();
      const other = await createArtist();
      await addArtwork(artist, 'Bir');
      await addArtwork(artist, 'Gizli', { visibility: 'private' });
      await addArtwork(artist, 'İşleniyor', { status: 'processing' });
      await addArtwork(artist, 'Bozuk', { status: 'failed' });
      // Still on its way from the phone: not in the list until the file has arrived.
      await addArtwork(artist, 'Taslak', { status: 'draft' });
      await addArtwork(artist, 'Yükleniyor', { status: 'uploading' });
      const deleted = await addArtwork(artist, 'Silinmiş');
      await testDb.db
        .update(artworks)
        .set({ deletedAt: new Date() })
        .where(eq(artworks.id, deleted.id));
      await addArtwork(other, 'Başkasının');

      const res = await send(artist, 'GET', '/me/artworks');
      expect(res.status).toBe(200);
      const page = (await res.json()) as OwnArtworksPage;
      expect(page.items.map((item) => [item.title, item.visibility, item.status])).toEqual([
        ['Bir', 'profile', 'ready'],
        ['Gizli', 'private', 'ready'],
        ['İşleniyor', 'profile', 'processing'],
        ['Bozuk', 'profile', 'failed'],
      ]);
      expect(page.nextCursor).toBeNull();
    });

    it('pages with a cursor, and needs a session', async () => {
      const artist = await createArtist();
      for (const title of ['A', 'B', 'C']) await addArtwork(artist, title);

      const first = (await (
        await send(artist, 'GET', '/me/artworks?limit=2')
      ).json()) as OwnArtworksPage;
      expect(first.items.map((item) => item.title)).toEqual(['A', 'B']);
      const second = (await (
        await send(artist, 'GET', `/me/artworks?limit=2&cursor=${first.nextCursor}`)
      ).json()) as OwnArtworksPage;
      expect(second).toMatchObject({ nextCursor: null });
      expect(second.items.map((item) => item.title)).toEqual(['C']);

      expect((await send(null, 'GET', '/me/artworks')).status).toBe(401);
    });
  });

  describe('GET / PUT /me/portfolio', () => {
    it('saves the wall, hanging and blocks, and the public profile shows them', async () => {
      const artist = await createArtist();
      const read = (await (await send(artist, 'GET', '/me/portfolio')).json()) as OwnPortfolio;
      expect(read).toMatchObject({ data: defaultPortfolio(), status: 'published' });

      const featured = await addArtwork(artist, 'Gizli', { visibility: 'private' });
      const data: PortfolioData = {
        root: { props: { wall: 'viridyan', hanging: 'line', label: 'minimal' } },
        content: [
          { type: 'Gallery', props: { id: 'gallery', source: 'all', hanging: 'inherit' } },
          { type: 'Hero', props: { id: 'hero', layout: 'centered', hidden: true } },
          { type: 'Featured', props: { id: 'one', artworkId: featured.id } },
        ],
      };
      const res = await send(artist, 'PUT', '/me/portfolio', data);
      expect(res.status).toBe(200);
      expect(((await res.json()) as OwnPortfolio).data).toEqual(data);

      const profile = (await (await send(null, 'GET', `/profiles/${artist.username}`)).json()) as {
        wall: string;
        portfolio: PortfolioData;
      };
      expect(profile.wall).toBe('viridyan');
      expect(profile.portfolio).toEqual(data);
    });

    it("rejects invalid blocks and Featured blocks pointing at someone else's work", async () => {
      const artist = await createArtist();
      const other = await createArtist();
      const theirs = await addArtwork(other, 'Başkasının');
      const base = defaultPortfolio();

      const invalid = await send(artist, 'PUT', '/me/portfolio', {
        ...base,
        root: { props: { ...base.root.props, wall: 'pembe' } },
      });
      expect(invalid.status).toBe(400);
      expect(((await invalid.json()) as ErrorBody).error.code).toBe('VALIDATION_ERROR');

      const borrowed = await send(artist, 'PUT', '/me/portfolio', {
        ...base,
        content: [{ type: 'Featured', props: { id: 'f', artworkId: theirs.id } }],
      });
      expect(borrowed.status).toBe(400);
      expect((await borrowed.json()) as ErrorBody).toMatchObject({
        error: { code: 'PORTFOLIO_ARTWORK_UNAVAILABLE', details: { artworkIds: [theirs.id] } },
      });

      expect((await send(null, 'PUT', '/me/portfolio', base)).status).toBe(401);
      const suspended = { ...artist, status: 'suspended' as const };
      expect((await send(suspended, 'PUT', '/me/portfolio', base)).status).toBe(403);
    });
  });

  describe('POST /me/delete and /me/delete/cancel', () => {
    it('hides the account at once, keeps 30 days to change one’s mind, and restores it', async () => {
      const artist = await createArtist();
      const work = await addArtwork(artist, 'Gece');

      const wrong = await send(artist, 'POST', '/me/delete', { username: 'baska.biri' });
      expect(wrong.status).toBe(400);
      expect(((await wrong.json()) as ErrorBody).error.code).toBe('DELETION_CONFIRMATION_MISMATCH');

      const before = Date.now();
      // Typed the way a Turkish keyboard might: capitals and spaces are forgiven.
      const res = await send(artist, 'POST', '/me/delete', {
        username: ` ${artist.username.toLocaleUpperCase('tr-TR')} `,
      });
      expect(res.status).toBe(200);
      const state = (await res.json()) as AccountDeletionState;
      expect(state.status).toBe('pending_deletion');
      const days = (Date.parse(state.deletesAt ?? '') - before) / 86_400_000;
      expect(days).toBeGreaterThan(29.99);
      expect(days).toBeLessThan(30.01);

      const [row] = await testDb.db.select().from(user).where(eq(user.id, artist.userId));
      expect(row).toMatchObject({ status: 'pending_deletion' });
      expect(row?.deletionRequestedAt).toBeInstanceOf(Date);

      // Gone for everyone else: the profile and its works answer 404.
      expect((await send(null, 'GET', `/profiles/${artist.username}`)).status).toBe(404);
      expect((await send(null, 'GET', `/artworks/${work.id}`)).status).toBe(404);

      // The owner (whose session now reads as pending) sees the date, cannot write, can cancel.
      const pending = { ...artist, status: 'pending_deletion' as const };
      const me = (await (await send(pending, 'GET', '/me')).json()) as Me;
      expect(me.user).toMatchObject({ status: 'pending_deletion', deletesAt: state.deletesAt });
      expect((await send(pending, 'PUT', '/me/portfolio', defaultPortfolio())).status).toBe(403);
      expect(
        (await send(pending, 'POST', '/me/delete', { username: artist.username })).status,
      ).toBe(403);

      const cancel = await send(pending, 'POST', '/me/delete/cancel');
      expect(cancel.status).toBe(200);
      expect((await cancel.json()) as AccountDeletionState).toEqual({
        status: 'active',
        deletesAt: null,
      });
      const [restored] = await testDb.db.select().from(user).where(eq(user.id, artist.userId));
      expect(restored).toMatchObject({ status: 'active', deletionRequestedAt: null });
      expect((await send(null, 'GET', `/profiles/${artist.username}`)).status).toBe(200);
    });

    it('lets neither an active nor a suspended account "cancel" its way back', async () => {
      const artist = await createArtist();
      expect((await send(artist, 'POST', '/me/delete/cancel')).status).toBe(403);
      const suspended = { ...artist, status: 'suspended' as const };
      expect((await send(suspended, 'POST', '/me/delete/cancel')).status).toBe(403);
      expect(
        (await send(suspended, 'POST', '/me/delete', { username: artist.username })).status,
      ).toBe(403);
    });
  });
});
