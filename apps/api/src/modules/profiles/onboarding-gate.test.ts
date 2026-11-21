import type { ErrorBody } from '@tuval/shared';
import { describe, expect, it } from 'vitest';

import type { Actor } from '../../lib/session';
import { buildTestApp, TEST_APP_URL } from '../../test/app';
import { createPerson } from '../../test/clubs';
import { useTestDb } from '../../test/db';

/**
 * Until the welcome step is done (ARCHITECTURE.md §8.1) an account can only finish it, or
 * leave: a Google sign-up has not accepted the terms yet, so it may not act on the site.
 */
describe('before the welcome step', () => {
  const testDb = useTestDb();

  function send(actor: Actor, method: string, path: string, body?: unknown) {
    const app = buildTestApp({ db: testDb.db, getSession: () => Promise.resolve(actor) });
    return app.request(`/api/v1${path}`, {
      method,
      headers: {
        origin: TEST_APP_URL,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  const codeOf = async (res: Response) => ((await res.json()) as ErrorBody).error.code;

  async function newcomer() {
    return { ...(await createPerson(testDb.db)), onboarded: false };
  }

  it('turns away everything else with ONBOARDING_REQUIRED', async () => {
    const actor = await newcomer();
    const someone = await createPerson(testDb.db);
    const file = {
      mime: 'image/jpeg',
      bytes: 1000,
      width: 100,
      height: 100,
      sha256: 'a'.repeat(64),
    };
    const refused: [string, string, unknown?][] = [
      ['POST', '/artworks/drafts', { title: 'Kumru', medium: 'suluboya', file }],
      ['GET', '/me/artworks'],
      ['GET', '/me/portfolio'],
      ['PUT', '/me/portfolio', { blocks: [] }],
      ['PATCH', '/me/profile', { title: 'Ressam' }],
      ['POST', '/upload-sessions'],
      ['POST', '/clubs', { name: 'Resim Kulübü' }],
      ['GET', '/notifications'],
      ['POST', '/reports', { target: { type: 'profile', id: someone.userId }, reason: 'spam' }],
    ];
    for (const [method, path, body] of refused) {
      const res = await send(actor, method, path, body);
      expect([method, path, res.status]).toEqual([method, path, 403]);
      expect(await codeOf(res)).toBe('ONBOARDING_REQUIRED');
    }
  });

  it('leaves open what finishes the step, and reading the site as a visitor', async () => {
    const actor = await newcomer();

    const me = await send(actor, 'GET', '/me');
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({ onboarded: false });
    expect((await send(actor, 'GET', '/me/username-available?u=bambaskaad')).status).toBe(200);
    expect(
      (
        await send(actor, 'POST', '/me/media/upload-url', {
          kind: 'avatar',
          mime: 'image/jpeg',
          bytes: 1000,
        })
      ).status,
    ).not.toBe(403);
    expect((await send(actor, 'GET', '/home')).status).toBe(200);
    expect((await send(actor, 'GET', '/artworks')).status).toBe(200);

    const done = await send(actor, 'POST', '/me/onboarding', {
      username: actor.username,
      wall: 'gesso',
    });
    expect(done.status).toBe(200);
  });

  it('opens up once the step is done', async () => {
    const actor = await createPerson(testDb.db);
    expect((await send(actor, 'GET', '/me/portfolio')).status).toBe(200);
    expect((await send(actor, 'GET', '/notifications')).status).toBe(200);
  });
});
