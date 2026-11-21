import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import { createAccount as createOnboardedAccount, PASSWORD, uniqueSurname } from './accounts';

/** A verified account that has finished the welcome step; returns its email. */
async function createAccount(page: Page, request: APIRequestContext, name: string) {
  return (await createOnboardedAccount(page, request, name, 'session')).email;
}

async function signIn(page: Page, email: string) {
  await page.getByLabel('E-posta').fill(email);
  await page.getByLabel('Şifre').fill(PASSWORD);
  await page.getByRole('button', { name: 'Giriş yap' }).click();
}

test('a protected page sends visitors to sign-in and brings them back afterwards', async ({
  page,
  request,
}) => {
  const email = await createAccount(page, request, 'Zeynep Arslan');
  await page.context().clearCookies();

  await page.goto('/panel');
  await expect(page).toHaveURL('/giris?sonra=%2Fpanel');

  await signIn(page, email);
  await expect(page).toHaveURL('/panel');
  await expect(page.getByRole('heading', { name: 'Merhaba Zeynep' })).toBeVisible();
});

test('a stale session cookie does not get past the layout check', async ({ page, context }) => {
  // proxy.ts only sees that a cookie exists; the layout asks the API and redirects.
  await context.addCookies([
    {
      name: 'better-auth.session_token',
      value: 'not-a-real-session',
      url: 'http://localhost:3000',
    },
  ]);
  await page.goto('/panel');
  await expect(page).toHaveURL('/giris?sonra=%2Fpanel');
  // The sign-in page must stay reachable with that cookie, or the user would be stuck.
  await expect(page.getByRole('heading', { name: 'Giriş yap' })).toBeVisible();
});

test('signed-in users are sent away from sign-in and sign-up', async ({ page, request }) => {
  await createAccount(page, request, 'Zeynep Arslan');

  await page.goto('/giris');
  await expect(page).toHaveURL('/');
  await page.goto('/kayit');
  await expect(page).toHaveURL('/');
});

test('the user menu shows the account, links to the portfolio, and signs out', async ({
  page,
  request,
}) => {
  await createAccount(page, request, 'Işıl Çağlar');
  await page.goto('/');

  await page.getByRole('button', { name: 'Işıl Çağlar hesap menüsü' }).click();
  const menu = page.getByRole('menu');
  await expect(menu).toContainText('Işıl Çağlar');
  // Earlier runs may hold "isilcaglar"; the generator then offers isil.caglar, isilcaglar2…
  // and, once those attempts run out on a long-lived database, sanatci + a short id.
  await expect(menu).toContainText(/@(isil\.?caglar\d*|sanatci[a-z0-9]{8})/);

  await menu.getByRole('menuitem', { name: 'Portfolyom' }).click();
  await expect(page).toHaveURL(/\/@(isil\.?caglar\d*|sanatci[a-z0-9]{8})$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Işıl Çağlar' })).toBeVisible();
  await expect(page.getByText('Henüz eser yok. İlk eserini telefonundan ekle.')).toBeVisible();

  await page.getByRole('button', { name: 'Işıl Çağlar hesap menüsü' }).click();
  await page.getByRole('menuitem', { name: 'Çıkış yap' }).click();
  await expect(page).toHaveURL('/');
  // The account menu gives way to the sign-in link (inside the menu sheet below 1024px).
  await expect(page.getByRole('button', { name: /hesap menüsü$/ })).toHaveCount(0);

  const cookies = await page.context().cookies();
  expect(
    cookies.some((cookie) => cookie.name.endsWith('session_token') && cookie.value !== ''),
  ).toBe(false);
  await page.goto('/panel');
  await expect(page).toHaveURL('/giris?sonra=%2Fpanel');
});

test('a portfolio is public at /@username, and an unknown name is a 404', async ({
  page,
  request,
  browser,
}) => {
  const name = `Deniz ${uniqueSurname('Kaya')}`;
  await createAccount(page, request, name);
  await page.goto('/panel');
  await page.getByRole('link', { name: 'Portfolyomu gör' }).click();
  await expect(page).toHaveURL(/\/@deniz\.?kaya[a-z]{6}\d*$/);
  const portfolioUrl = page.url();

  // A visitor without any cookies sees the same page, with the visitor wording.
  const context = await browser.newContext();
  const visitor = await context.newPage();
  const response = await visitor.goto(portfolioUrl);
  expect(response?.status()).toBe(200);
  await expect(visitor.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(visitor.getByText('Henüz eser yok.')).toBeVisible();

  const missing = await visitor.goto('/@boyle-biri-kesinlikle-yok');
  expect(missing?.status()).toBe(404);
  await context.close();
});

test('the return path cannot point to another site', async ({ page, request }) => {
  const email = await createAccount(page, request, 'Zeynep Arslan');

  for (const target of ['https://evil.example/', '//evil.example/', String.raw`/\evil.example`]) {
    await page.context().clearCookies();
    await page.goto(`/giris?sonra=${encodeURIComponent(target)}`);
    await signIn(page, email);
    await expect(page).toHaveURL('/');
  }
});
