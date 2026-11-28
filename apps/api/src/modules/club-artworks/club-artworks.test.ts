import type {
  ArtworkVisibility,
  ClubArtworkCandidates,
  ClubArtworksPage,
  ErrorBody,
} from '@tuval/shared';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { artworkAssets, artworks, clubMembers } from '../../db/schema';
import { createMemoryRevalidator } from '../../lib/revalidate';
import type { Actor } from '../../lib/session';
import { buildTestApp, TEST_APP_URL } from '../../test/app';
import { createPerson, createTestClub, randomWord } from '../../test/clubs';
import { useTestDb } from '../../test/db';
import type { NewClub } from '../clubs/repository';

const SHA = 'a'.repeat(64);

/** A club's gallery (ROADMAP 6.6). */
describe('club gallery', () => {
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

  /** A finished work with its variants, as the pipeline leaves it. */
  async function work(
    owner: Actor,
    visibility: ArtworkVisibility = 'profile',
    status: 'ready' | 'processing' = 'ready',
  ) {
    const title = `Eser ${randomWord()}`;
    const [row] = await testDb.db
      .insert(artworks)
      .values({
        ownerId: owner.userId,
        title,
        slug: `${title.toLowerCase().replace(' ', '-')}-k3f9`,
        medium: 'suluboya',
        visibility,
        status,
        position: 'a0',
        aspectRatio: 0.75,
        searchText: title.toLowerCase(),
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

  const gallery = async (actor: Actor | null, slug: string) => {
    const res = await client(actor).send('GET', `/clubs/${slug}/artworks`);
    expect(res.status).toBe(200);
    return (await res.json()) as ClubArtworksPage;
  };
  const ids = (page: ClubArtworksPage) => page.items.map((item) => item.artwork.id);

  it('lets a member put in their own shown works, which everyone who sees the club sees', async () => {
    const { club, member } = await staffedClub();
    const first = await work(member, 'profile');
    const second = await work(member, 'public');
    const { send, revalidator } = client(member);

    expect(
      (await send('POST', `/clubs/${club.slug}/artworks`, { artworkId: first.id })).status,
    ).toBe(204);
    expect(
      (await send('POST', `/clubs/${club.slug}/artworks`, { artworkId: second.id })).status,
    ).toBe(204);
    // Again: nothing changes.
    expect(
      (await send('POST', `/clubs/${club.slug}/artworks`, { artworkId: first.id })).status,
    ).toBe(204);
    expect(revalidator.tags()).toEqual([`club:${club.slug}`]);

    const page = await gallery(null, club.slug);
    expect(ids(page)).toEqual([second.id, first.id]);
    expect(page.pageCount).toBe(1);
    expect(page.items.every((item) => !item.removable)).toBe(true);
    expect((await gallery(member, club.slug)).items.every((item) => item.removable)).toBe(true);
  });

  it('turns away others’ works, private or unfinished ones, and outsiders', async () => {
    const { club, member, other } = await staffedClub();
    const outsider = await createPerson(testDb.db);
    const { send } = client(member);

    for (const artwork of [
      await work(other),
      await work(member, 'private'),
      await work(member, 'profile', 'processing'),
    ]) {
      const res = await send('POST', `/clubs/${club.slug}/artworks`, { artworkId: artwork.id });
      expect(res.status).toBe(400);
      expect(await errorCode(res)).toBe('CLUB_ARTWORK_NOT_ELIGIBLE');
    }
    const own = await work(outsider);
    const res = await client(outsider).send('POST', `/clubs/${club.slug}/artworks`, {
      artworkId: own.id,
    });
    expect(res.status).toBe(403);
    expect(
      (await client(null).send('POST', `/clubs/${club.slug}/artworks`, { artworkId: own.id }))
        .status,
    ).toBe(401);
  });

  it('offers the member their own shown works, marking those already in', async () => {
    const { club, member } = await staffedClub();
    const inside = await work(member);
    const outside = await work(member, 'public');
    await work(member, 'private');
    await client(member).send('POST', `/clubs/${club.slug}/artworks`, { artworkId: inside.id });

    const res = await client(member).send('GET', `/clubs/${club.slug}/artworks/candidates`);
    expect(res.status).toBe(200);
    const { items } = (await res.json()) as ClubArtworkCandidates;
    expect(items.map((item) => [item.artwork.id, item.added])).toEqual([
      [outside.id, false],
      [inside.id, true],
    ]);
    expect((await client(null).send('GET', `/clubs/${club.slug}/artworks/candidates`)).status).toBe(
      401,
    );
  });

  it('drops a work while it is hidden or its artist is out of the club, and brings it back', async () => {
    const { club, member } = await staffedClub();
    const artwork = await work(member);
    await client(member).send('POST', `/clubs/${club.slug}/artworks`, { artworkId: artwork.id });

    await testDb.db
      .update(artworks)
      .set({ visibility: 'private' })
      .where(eq(artworks.id, artwork.id));
    expect(ids(await gallery(null, club.slug))).toEqual([]);
    await testDb.db
      .update(artworks)
      .set({ visibility: 'profile' })
      .where(eq(artworks.id, artwork.id));

    const membership = and(eq(clubMembers.clubId, club.id), eq(clubMembers.userId, member.userId));
    await testDb.db.update(clubMembers).set({ status: 'banned' }).where(membership);
    expect(ids(await gallery(null, club.slug))).toEqual([]);
    await testDb.db.update(clubMembers).set({ status: 'active' }).where(membership);
    expect(ids(await gallery(null, club.slug))).toEqual([artwork.id]);
  });

  it('lets the artist and the club’s admins take a work out, nobody else', async () => {
    const { club, member, other, admin } = await staffedClub();
    const first = await work(member);
    const second = await work(member);
    for (const artwork of [first, second]) {
      await client(member).send('POST', `/clubs/${club.slug}/artworks`, { artworkId: artwork.id });
    }

    expect((await gallery(admin, club.slug)).items.every((item) => item.removable)).toBe(true);
    expect(
      (await client(other).send('DELETE', `/clubs/${club.slug}/artworks/${first.id}`)).status,
    ).toBe(403);
    expect(
      (await client(member).send('DELETE', `/clubs/${club.slug}/artworks/${first.id}`)).status,
    ).toBe(204);
    expect(
      (await client(admin).send('DELETE', `/clubs/${club.slug}/artworks/${second.id}`)).status,
    ).toBe(204);
    expect(
      (await client(admin).send('DELETE', `/clubs/${club.slug}/artworks/${second.id}`)).status,
    ).toBe(404);
    expect(ids(await gallery(null, club.slug))).toEqual([]);
  });

  it('keeps a private club’s gallery with its members', async () => {
    const { club, member } = await staffedClub({ visibility: 'private' });
    const artwork = await work(member);
    await client(member).send('POST', `/clubs/${club.slug}/artworks`, { artworkId: artwork.id });

    expect((await client(null).send('GET', `/clubs/${club.slug}/artworks`)).status).toBe(404);
    expect(ids(await gallery(member, club.slug))).toEqual([artwork.id]);
  });

  it('refreshes the galleries holding a work when the work changes', async () => {
    const { club, member } = await staffedClub();
    const artwork = await work(member);
    await client(member).send('POST', `/clubs/${club.slug}/artworks`, { artworkId: artwork.id });

    const { send, revalidator } = client(member);
    const res = await send('PATCH', `/artworks/${artwork.id}`, { visibility: 'private' });
    expect(res.status).toBe(200);
    expect(revalidator.tags()).toContain(`club:${club.slug}`);
  });
});
