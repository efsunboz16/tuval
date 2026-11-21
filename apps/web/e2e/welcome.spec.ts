import path from 'node:path';

import { expect, test } from '@playwright/test';

import { createAccount, signUpVerified, uniqueSurname } from './accounts';

const AVATAR = path.join(import.meta.dirname, 'fixtures', 'avatar.png');

/** A username no other run has taken: lowercase letters and digits only. */
function freshUsername(prefix: string): string {
  return `${prefix}${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
}

// Phase 2 acceptance: sign up → verify email → welcome → own empty portfolio page.
test('a new artist signs up, sets up the portfolio on the welcome step and lands on it', async ({
  page,
  request,
  browser,
}) => {
  const name = `Efsun ${uniqueSurname('Yılmaz')}`;
  await signUpVerified(page, request, name, 'welcome');
  await page.getByRole('link', { name: 'Devam et' }).click();
  await expect(page).toHaveURL('/hosgeldin');
  await expect(page.getByRole('heading', { name: 'Hoş geldin, Efsun' })).toBeVisible();

  // The username was generated from the name; the artist picks another and sees it is free.
  await expect(page.getByLabel('Kullanıcı adı')).toHaveValue(/^efsun\.?yilmaz[a-z]{6}\d*$/);
  const username = freshUsername('efsun.');
  await page.getByLabel('Kullanıcı adı').fill(username);
  await expect(page.getByText('Bu kullanıcı adı kullanılabilir.')).toBeVisible();
  await expect(page.getByText(`Portfolyonun adresi: /@${username}`)).toBeVisible();

  await page.getByLabel('Unvan').fill('Resim öğrencisi');

  await page.getByLabel('Profil fotoğrafı').setInputFiles(AVATAR);
  await expect(page.getByText('Profil fotoğrafın kaydedildi.')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Profil fotoğrafın' })).toBeVisible();

  // The radio itself is visually hidden; people click its swatch label.
  await page.locator('label', { hasText: 'Viridyan' }).click();
  await expect(page.getByRole('radio', { name: 'Viridyan' })).toBeChecked();
  await page.getByRole('button', { name: 'Portfolyoma git' }).click();

  await expect(page).toHaveURL(`/@${username}`, { timeout: 15_000 });
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(page.getByText('Resim öğrencisi')).toBeVisible();
  await expect(page.getByText('Henüz eser yok. İlk eserini telefonundan ekle.')).toBeVisible();
  const avatar = page.getByRole('img', { name: `${name} profil fotoğrafı` });
  await expect(avatar).toBeVisible();
  // Served from the public bucket as the processed WebP, and actually decoded.
  await expect(avatar).toHaveAttribute('src', /\/avatars\/[0-9a-f-]+\/[0-9a-f]{8}\.webp$/);
  expect(await avatar.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(512);

  // The welcome step is done once: it now sends the artist on to the panel.
  await page.goto('/hosgeldin');
  await expect(page).toHaveURL('/panel');

  // Visitors see the published portfolio.
  const context = await browser.newContext();
  const visitor = await context.newPage();
  const response = await visitor.goto(`/@${username}`);
  expect(response?.status()).toBe(200);
  await expect(visitor.getByText('Resim öğrencisi')).toBeVisible();
  await context.close();
});

test('the panel waits until the welcome step is done', async ({ page, request }) => {
  await signUpVerified(page, request, 'Deniz Kaya', 'welcome');

  await page.goto('/panel');
  // With the page asked for, to go on to once the step is done.
  await expect(page).toHaveURL('/hosgeldin?sonra=%2Fpanel');
});

test('a taken username is reported live, with a free suggestion to use instead', async ({
  page,
  request,
  browser,
}) => {
  const { username: taken } = await createAccount(page, request, 'Ali Can', 'welcome');

  const context = await browser.newContext();
  const other = await context.newPage();
  await signUpVerified(other, context.request, 'Ali Can', 'welcome');
  await other.getByRole('link', { name: 'Devam et' }).click();
  await expect(other).toHaveURL('/hosgeldin');

  await other.getByLabel('Kullanıcı adı').fill(taken);
  await expect(other.getByText('Bu kullanıcı adı alınmış.')).toBeVisible();
  await other.getByRole('button', { name: 'Bunu kullan' }).click();
  await expect(other.getByLabel('Kullanıcı adı')).not.toHaveValue(taken);
  await expect(other.getByText('Bu kullanıcı adı kullanılabilir.')).toBeVisible();
  await context.close();
});

test('the welcome form explains invalid input instead of sending it', async ({ page, request }) => {
  await signUpVerified(page, request, 'Zeynep Arslan', 'welcome');
  await page.getByRole('link', { name: 'Devam et' }).click();
  await expect(page).toHaveURL('/hosgeldin');

  await page.getByLabel('Kullanıcı adı').fill('admin');
  await page.getByLabel('Unvan').fill('x'.repeat(81));
  await page.getByRole('button', { name: 'Portfolyoma git' }).click();
  await expect(page.getByText('Bu kullanıcı adı kullanılamaz. Başka bir ad dene.')).toBeVisible();
  await expect(page.getByText('Unvan en fazla 80 karakter olabilir.')).toBeVisible();
  await expect(page).toHaveURL('/hosgeldin');

  // Not an accepted image type: refused before anything is uploaded.
  await page.getByLabel('Profil fotoğrafı').setInputFiles({
    name: 'animasyon.gif',
    mimeType: 'image/gif',
    buffer: Buffer.from('GIF89a'),
  });
  await expect(
    page.getByText('Bu dosya türü desteklenmiyor. JPEG, PNG ya da WebP bir fotoğraf seç.'),
  ).toBeVisible();
});

// Leaving the welcome step half-done (a Google sign-up has not even accepted the terms yet)
// does not open the site: every page leads back to it, the API refuses the account, and
// the only other way is to sign out.
test('the welcome step cannot be skipped by going to another page', async ({ page, request }) => {
  test.setTimeout(90_000);
  await signUpVerified(page, request, `Ece ${uniqueSurname('Gül')}`, 'welcome');

  for (const path of ['/', '/kesfet', '/kulupler', '/panel/eserler']) {
    await page.goto(path);
    await expect(page).toHaveURL(
      path === '/' ? '/hosgeldin' : `/hosgeldin?sonra=${encodeURIComponent(path)}`,
    );
    await expect(page.getByRole('heading', { name: 'Hoş geldin, Ece' })).toBeVisible();
  }
  // The documents it asks consent for stay readable.
  await page.goto('/kvkk');
  await expect(page).toHaveURL('/kvkk');

  // The API is closed to the account too, but for the step itself.
  const origin = new URL(page.url()).origin;
  const refused = await page.request.post('/api/v1/upload-sessions', { headers: { origin } });
  expect(refused.status()).toBe(403);
  expect(((await refused.json()) as { error: { code: string } }).error.code).toBe(
    'ONBOARDING_REQUIRED',
  );

  // Finishing it goes on to the page that was asked for, and the site is open.
  await page.goto('/kesfet');
  await expect(page.getByRole('button', { name: 'Portfolyoma git' })).toBeEnabled();
  await page.getByRole('button', { name: 'Portfolyoma git' }).click();
  await expect(page).toHaveURL('/kesfet', { timeout: 15_000 });
  await page.goto('/kulupler');
  await expect(page).toHaveURL('/kulupler');
});

test('someone who does not want to go on signs out from the welcome step', async ({
  page,
  request,
}) => {
  await signUpVerified(page, request, `Can ${uniqueSurname('Öz')}`, 'welcome');
  await page.goto('/hosgeldin');
  await page.getByRole('button', { name: 'Çıkış yap' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('banner').getByRole('link', { name: 'Giriş yap' })).toBeVisible();
});
