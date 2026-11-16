import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { createApp } from '../app';
import { account, user } from '../db/schema';
import { createLogger } from '../lib/logger';
import type { Mail } from '../lib/mailer';
import { useTestDb } from '../test/db';
import { createAuth } from './index';

const APP_URL = 'http://localhost:3000';
const logger = createLogger({ level: 'silent', pretty: false });

describe('auth', () => {
  const testDb = useTestDb();

  function setup() {
    const sent: Mail[] = [];
    const auth = createAuth({
      db: testDb.db,
      mailer: {
        send: (mail) => {
          sent.push(mail);
          return Promise.resolve();
        },
      },
      logger,
      secret: 'test-only-secret-test-only-secret-0000',
      baseUrl: APP_URL,
      appUrl: APP_URL,
      isDevelopment: false,
    });
    const app = createApp({
      logger,
      appUrl: APP_URL,
      pingDb: () => Promise.resolve(true),
      authHandler: auth.handler,
    });

    const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
      app.request(`/api/auth${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: APP_URL, ...headers },
        body: JSON.stringify(body),
      });

    return { app, sent, post };
  }

  const credentials = {
    email: 'ayse@example.com',
    password: 'cok-gizli-sifre-1',
    name: 'Ayşe Demir',
    acceptTerms: true,
    acceptPrivacy: true,
  };

  /** Pulls the verification or reset link out of a sent email. */
  function linkIn(mail: Mail | undefined): URL {
    const match = mail?.text.match(/https?:\/\/\S+/);
    if (!match) throw new Error('no link found in email');
    return new URL(match[0]);
  }

  it('creates an unverified user with default role and status, and emails a verification link', async () => {
    const { post, sent } = setup();

    const res = await post('/sign-up/email', credentials);
    expect(res.status).toBe(200);

    const [row] = await testDb.db.select().from(user).where(eq(user.email, credentials.email));
    expect(row).toMatchObject({
      name: 'Ayşe Demir',
      emailVerified: false,
      platformRole: 'user',
      status: 'active',
      deletionRequestedAt: null,
    });
    // UUIDv7: the version nibble is 7.
    expect(row?.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );

    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: credentials.email, subject: 'E-posta adresini doğrula' });
    expect(sent[0]?.text).toContain('Merhaba Ayşe Demir,');
    const link = linkIn(sent[0]);
    expect(link.origin).toBe(APP_URL);
    expect(link.pathname).toBe('/api/auth/verify-email');
  });

  it('stores a password hash, never the password, and does not return it', async () => {
    const { post } = setup();

    const res = await post('/sign-up/email', credentials);
    const body = await res.text();
    expect(body).not.toContain(credentials.password);

    const [created] = await testDb.db.select().from(user).where(eq(user.email, credentials.email));
    const [credential] = await testDb.db
      .select()
      .from(account)
      .where(eq(account.userId, created?.id ?? ''));
    expect(credential?.providerId).toBe('credential');
    expect(credential?.password).toBeTruthy();
    expect(credential?.password).not.toContain(credentials.password);
    expect(body).not.toContain(credential?.password ?? 'missing');
  });

  it('refuses sign-in until the email is verified, then signs in and returns a session', async () => {
    const { app, post, sent } = setup();
    await post('/sign-up/email', credentials);

    const early = await post('/sign-in/email', credentials);
    expect(early.status).toBe(403);
    expect(early.headers.get('set-cookie')).toBeNull();

    const link = linkIn(sent[0]);
    const verified = await app.request(link.pathname + link.search, { redirect: 'manual' });
    expect(verified.status).toBeLessThan(400);

    const [row] = await testDb.db.select().from(user).where(eq(user.email, credentials.email));
    expect(row?.emailVerified).toBe(true);

    const signedIn = await post('/sign-in/email', credentials);
    expect(signedIn.status).toBe(200);
    const cookie = signedIn.headers.get('set-cookie') ?? '';
    expect(cookie).toMatch(/session_token=/);
    expect(cookie.toLowerCase()).toContain('httponly');
    expect(cookie.toLowerCase()).toContain('samesite=lax');

    const session = await app.request('/api/auth/get-session', {
      headers: { cookie: cookie.split(';')[0] ?? '' },
    });
    const sessionBody = (await session.json()) as {
      user?: { email?: string; platformRole?: string };
    };
    expect(sessionBody.user).toMatchObject({ email: credentials.email, platformRole: 'user' });
  });

  it('rejects a wrong password with the same status as an unknown account', async () => {
    const { app, post, sent } = setup();
    await post('/sign-up/email', credentials);
    const link = linkIn(sent[0]);
    await app.request(link.pathname + link.search, { redirect: 'manual' });

    const wrong = await post('/sign-in/email', { ...credentials, password: 'yanlis-sifre-123' });
    const unknown = await post('/sign-in/email', {
      email: 'yok@example.com',
      password: 'herhangi-bir-sey',
    });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
  });

  it('never lets a client choose its own role or status', async () => {
    const { post } = setup();

    await post('/sign-up/email', { ...credentials, platformRole: 'admin', status: 'suspended' });

    const rows = await testDb.db.select().from(user).where(eq(user.email, credentials.email));
    // Either the request is rejected outright or the fields are ignored; both are safe.
    for (const row of rows) {
      expect(row.platformRole).toBe('user');
      expect(row.status).toBe('active');
    }
  });

  it('rejects passwords shorter than 8 characters', async () => {
    const { post, sent } = setup();

    const res = await post('/sign-up/email', { ...credentials, password: 'kisa123' });
    expect(res.status).toBe(400);
    expect(sent).toHaveLength(0);
  });

  it('sends a reset link for a known address and answers the same way for an unknown one', async () => {
    const { post, sent } = setup();
    await post('/sign-up/email', credentials);
    sent.length = 0;

    const known = await post('/request-password-reset', {
      email: credentials.email,
      redirectTo: `${APP_URL}/sifre-sifirla`,
    });
    const unknown = await post('/request-password-reset', {
      email: 'yok@example.com',
      redirectTo: `${APP_URL}/sifre-sifirla`,
    });

    expect(known.status).toBe(200);
    expect(unknown.status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: credentials.email, subject: 'Şifreni sıfırla' });
  });

  it('does not offer Google sign-in when no credentials are configured', async () => {
    const { post } = setup();

    const res = await post('/sign-in/social', { provider: 'google', callbackURL: APP_URL });
    expect(res.status).toBeGreaterThanOrEqual(400);
  });
});
