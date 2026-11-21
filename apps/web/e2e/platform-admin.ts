import { execFileSync } from 'node:child_process';
import path from 'node:path';

import { expect, request as playwright, type APIRequestContext, type Page } from '@playwright/test';

import { PASSWORD } from './accounts';
import { linkFromEmail, uniqueEmail } from './mailpit';

// Platform roles (ROADMAP 6.9) change only through the API's CLI, `admin:role`; these
// helpers run it against the same database the servers use (the repo's .env).

const REPO = path.resolve(import.meta.dirname, '../../..');

/** Gives the account with this email a platform role, as an operator would. */
export function grantPlatformRole(email: string, role: 'user' | 'editor' | 'admin') {
  execFileSync('pnpm', ['--dir', REPO, '--filter', '@tuval/api', 'admin:role', email, role], {
    stdio: 'pipe',
    // pnpm is a .cmd script on Windows.
    shell: process.platform === 'win32',
  });
}

let admin: Promise<APIRequestContext> | null = null;

/**
 * A signed-in platform admin for API calls, made once per worker: signed up through the
 * auth API, verified through the email's link (which signs in), then given the role.
 */
export function platformAdminApi(baseURL: string): Promise<APIRequestContext> {
  admin ??= (async () => {
    const context = await playwright.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } });
    const email = uniqueEmail('platform-admin');
    const signUp = await context.post('/api/auth/sign-up/email', {
      data: {
        name: 'Platform Yöneticisi',
        email,
        password: PASSWORD,
        acceptTerms: true,
        acceptPrivacy: true,
        isMinor: false,
        guardianConsent: false,
        callbackURL: '/',
      },
    });
    expect(signUp.ok(), await signUp.text()).toBe(true);
    // Mailpit turns away requests that carry an Origin header: ask it from a bare context.
    const mail = await playwright.newContext();
    const link = await linkFromEmail(mail, email, 'E-posta adresini doğrula');
    await mail.dispose();
    await context.get(link);
    // The welcome step comes before anything else the account does.
    const me = (await (await context.get('/api/v1/me')).json()) as {
      profile: { username: string };
    };
    const onboarded = await context.post('/api/v1/me/onboarding', {
      data: { username: me.profile.username, wall: 'gesso' },
    });
    expect(onboarded.ok(), await onboarded.text()).toBe(true);
    grantPlatformRole(email, 'admin');
    return context;
  })();
  return admin;
}

/**
 * Makes a club through the API as the signed-in page and, when new clubs wait for
 * approval (CLUB_REQUIRES_APPROVAL), approves it as a platform admin, so it is live.
 */
export async function makeLiveClub(
  page: Page,
  name: string,
  joinPolicy: 'open' | 'request' | 'invite_only' = 'open',
) {
  const origin = new URL(page.url()).origin;
  const res = await page.request.post('/api/v1/clubs', {
    headers: { origin },
    data: {
      name,
      schoolName: 'Işıklar Anadolu Lisesi',
      schoolType: 'lise',
      city: 'Eskişehir',
      joinPolicy,
    },
  });
  expect(res.status()).toBe(201);
  const club = (await res.json()) as { id: string; slug: string; status: string };
  if (club.status === 'pending') {
    const api = await platformAdminApi(origin);
    const approved = await api.post(`/api/v1/admin/clubs/${club.id}/approve`);
    expect(approved.status()).toBe(204);
  }
  return { id: club.id, slug: club.slug };
}
