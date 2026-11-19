import { positionBetween, type Home } from '@tuval/shared';
import { describe, expect, it } from 'vitest';

import { artworkAssets, user } from '../db/schema';
import { insertArtwork } from '../modules/artworks/repository';
import { ensureProfile } from '../modules/profiles/service';
import { buildTestApp, TEST_APP_URL, testActor } from '../test/app';
import { useTestDb } from '../test/db';
import { createMemoryStorage } from '../test/storage';
import { createMemoryRevalidator, type ContentEvent } from './revalidate';
import type { Actor } from './session';

const consents = { acceptTerms: true as const, acceptPrivacy: true as const, isMinor: false };
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** ROADMAP 5.7: changes reach the revalidator, which also empties the API's home cache. */
describe('content events', () => {
  const testDb = useTestDb();

  async function world() {
    const suffix = Array.from({ length: 8 }, () =>
      String.fromCharCode(97 + Math.floor(Math.random() * 26)),
    ).join('');
    const name = `Ressam ${suffix}`;
    const email = `${crypto.randomUUID()}@example.com`;
    const [row] = await testDb.db.insert(user).values({ name, email }).returning();
    if (!row) throw new Error('user insert failed');
    const profile = await ensureProfile(testDb.db, { userId: row.id, name, consents });
    const actor: Actor = testActor({ userId: row.id, name, email });
    const revalidator = createMemoryRevalidator();
    const app = buildTestApp({
      db: testDb.db,
      storage: createMemoryStorage(),
      revalidator,
      getSession: () => Promise.resolve(actor),
    });
    const send = (method: string, path: string, body?: unknown) =>
      app.request(`/api/v1${path}`, {
        method,
        headers: { 'content-type': 'application/json', origin: TEST_APP_URL },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    return { actor, username: profile.username, revalidator, app, send };
  }

  let position: string | null = null;
  async function readyWork(owner: Actor, title: string, visibility: 'public' | 'profile') {
    position = positionBetween(position, null);
    const artwork = await insertArtwork(testDb.db, {
      ownerId: owner.userId,
      title,
      slug: `${title.toLowerCase()}-ab12`,
      medium: 'suluboya',
      visibility,
      publicConsentAt: visibility === 'public' ? new Date() : null,
      status: 'ready',
      position,
      aspectRatio: 0.75,
      thumbhash: 'abc',
      publishedAt: new Date(),
      searchText: title.toLowerCase(),
    });
    await testDb.db.insert(artworkAssets).values(
      (['avif', 'webp'] as const).map((format) => ({
        artworkId: artwork.id,
        kind: 'variant' as const,
        variant: 'w320' as const,
        format,
        bucket: 'public' as const,
        storageKey: `art/${artwork.id}/w320-00000000.${format}`,
        width: 320,
        height: 427,
        bytes: 1000,
        sha256: 'a'.repeat(64),
      })),
    );
    return artwork;
  }

  it('reports a public work leaving the gallery to every public list', async () => {
    const w = await world();
    const work = await readyWork(w.actor, 'Gece', 'public');

    expect((await w.send('PATCH', `/artworks/${work.id}`, { visibility: 'profile' })).status).toBe(
      200,
    );
    expect(w.revalidator.events).toEqual<ContentEvent[]>([
      { type: 'artwork', artworkId: work.id, username: w.username, inGallery: true },
    ]);
    expect(w.revalidator.tags()).toEqual(
      expect.arrayContaining(['home', 'gallery', 'search', 'posts', `profile:${w.username}`]),
    );
  });

  it('keeps a portfolio-only work to its pages, and an order change to the portfolio', async () => {
    const w = await world();
    const work = await readyWork(w.actor, 'Sabah', 'profile');

    await w.send('PATCH', `/artworks/${work.id}`, { title: 'Sabah ışığı' });
    await w.send('PUT', '/me/artworks/order', [
      { artworkId: work.id, position: positionBetween(null, null) },
    ]);
    expect(w.revalidator.events).toEqual<ContentEvent[]>([
      { type: 'artwork', artworkId: work.id, username: w.username, inGallery: false },
      { type: 'portfolio', username: w.username },
    ]);
  });

  it('reports a deleted public work and an artist renaming everywhere they appear', async () => {
    const w = await world();
    const work = await readyWork(w.actor, 'Liman', 'public');

    await w.send('DELETE', `/artworks/${work.id}`);
    await w.send('PATCH', '/me/profile', { firstName: 'Yeni' });
    expect(w.revalidator.events).toEqual<ContentEvent[]>([
      { type: 'artwork', artworkId: work.id, username: w.username, inGallery: true },
      { type: 'artist', usernames: [w.username] },
    ]);
  });

  it('empties the API home cache when the home tag goes stale', async () => {
    const w = await world();
    const work = await readyWork(w.actor, 'Duvar', 'public');
    const wall = async () =>
      ((await (await w.app.request('/api/v1/home')).json()) as Home).wall.artworks.map(
        (artwork) => artwork.id,
      );

    expect(await wall()).toContain(work.id);
    await w.send('PATCH', `/artworks/${work.id}`, { visibility: 'profile' });
    await tick();
    // Within the cache's minute, yet the hidden work is gone from the wall.
    expect(await wall()).not.toContain(work.id);
  });
});
