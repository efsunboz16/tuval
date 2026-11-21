import { expect, test, type Page } from '@playwright/test';

import { linkFromEmail, uniqueEmail } from './mailpit';

const PASSWORD = 'cok-gizli-sifre-1';

async function fillSignUp(page: Page, email: string, name = 'Efsun Yılmaz') {
  await page.goto('/kayit');
  await page.getByLabel('Ad soyad').fill(name);
  await page.getByLabel('E-posta').fill(email);
  await page.getByLabel('Şifre').fill(PASSWORD);
}

async function signUp(page: Page, email: string) {
  await fillSignUp(page, email);
  await page.getByLabel('Kullanım şartlarını kabul ediyorum.').check();
  await page.getByLabel('KVKK aydınlatma metnini okudum.').check();
  await page.getByRole('button', { name: 'Hesap oluştur' }).click();
  await expect(page).toHaveURL('/eposta-dogrula');
}

test('sign up, verify by email, then sign in', async ({ page, request, browser }) => {
  const email = uniqueEmail('signup');

  await signUp(page, email);
  await expect(page.getByRole('heading', { name: 'E-posta adresini doğrula' })).toBeVisible();
  // The address is remembered for "send a new link" without being in the URL.
  await expect(page.getByLabel('E-posta')).toHaveValue(email);

  const link = await linkFromEmail(request, email, 'E-posta adresini doğrula');
  await page.goto(link);
  await expect(page.getByRole('heading', { name: 'E-posta adresin doğrulandı' })).toBeVisible();
  await page.getByRole('link', { name: 'Devam et' }).click();
  await expect(page).toHaveURL('/hosgeldin');

  // A fresh browser (no cookies) can now sign in with the password.
  const context = await browser.newContext();
  const fresh = await context.newPage();
  await fresh.goto('/giris');
  await fresh.getByLabel('E-posta').fill(email);
  await fresh.getByLabel('Şifre').fill(PASSWORD);
  await fresh.getByRole('button', { name: 'Giriş yap' }).click();
  // Signed in, with the welcome step still ahead: the site waits until it is done.
  await expect(fresh).toHaveURL('/hosgeldin');
  const cookies = await context.cookies();
  expect(cookies.some((cookie) => cookie.name.includes('session_token') && cookie.httpOnly)).toBe(
    true,
  );
  await context.close();
});

test('sign-up requires the consents and explains what is missing', async ({ page }) => {
  await fillSignUp(page, uniqueEmail('noconsent'));
  await page.getByRole('button', { name: 'Hesap oluştur' }).click();

  await expect(page.getByText('Devam etmek için bu kutuyu işaretle.')).toHaveCount(2);
  await expect(page).toHaveURL('/kayit');

  // Declaring to be a minor reveals the guardian consent, which then becomes mandatory.
  await page.getByLabel('Kullanım şartlarını kabul ediyorum.').check();
  await page.getByLabel('KVKK aydınlatma metnini okudum.').check();
  await page.getByLabel('18 yaşından küçüğüm.').check();
  await page.getByRole('button', { name: 'Hesap oluştur' }).click();
  await expect(page.getByText('18 yaşından küçüksen velinin izni gerekiyor.')).toBeVisible();
});

test('sign-up validates fields before sending anything', async ({ page }) => {
  await page.goto('/kayit');
  await page.getByLabel('E-posta').fill('bu-eposta-degil');
  await page.getByLabel('Şifre').fill('kisa');
  await page.getByRole('button', { name: 'Hesap oluştur' }).click();

  await expect(page.getByText('Adını ve soyadını yaz.')).toBeVisible();
  await expect(page.getByText('Geçerli bir e-posta adresi yaz.')).toBeVisible();
  await expect(page.getByText('Şifre en az 8 karakter olmalı.')).toBeVisible();
  await expect(page.getByLabel('E-posta')).toHaveAttribute('aria-invalid', 'true');
});

test('sign-in refuses an unverified account and offers a new link', async ({ page }) => {
  const email = uniqueEmail('unverified');
  await signUp(page, email);

  await page.goto('/giris');
  await page.getByLabel('E-posta').fill(email);
  await page.getByLabel('Şifre').fill(PASSWORD);
  await page.getByRole('button', { name: 'Giriş yap' }).click();

  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    'Bu e-posta adresi doğrulanmamış.',
  );
  await page.getByRole('link', { name: 'Yeni bağlantı iste' }).click();
  await expect(page).toHaveURL('/eposta-dogrula');
  await expect(page.getByLabel('E-posta')).toHaveValue(email);
});

test('sign-in gives the same message for a wrong password and an unknown account', async ({
  page,
}) => {
  await page.goto('/giris');
  await page.getByLabel('E-posta').fill(uniqueEmail('nobody'));
  await page.getByLabel('Şifre').fill('herhangi-bir-sifre');
  await page.getByRole('button', { name: 'Giriş yap' }).click();

  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    'E-posta ya da şifre yanlış.',
  );
});

test('password reset: request a link, set a new password, sign in with it', async ({
  page,
  request,
}) => {
  const email = uniqueEmail('reset');
  await signUp(page, email);
  await page.goto(await linkFromEmail(request, email, 'E-posta adresini doğrula'));
  await page.context().clearCookies();

  await page.goto('/giris');
  await page.getByRole('link', { name: 'Şifremi unuttum' }).click();
  await expect(page).toHaveURL('/sifre-sifirla');
  await page.getByLabel('E-posta').fill(email);
  await page.getByRole('button', { name: 'Bağlantı gönder' }).click();
  await expect(page.getByRole('main').getByRole('status')).toContainText(
    'şifre yenileme bağlantısı gönderildi',
  );

  await page.goto(await linkFromEmail(request, email, 'Şifreni sıfırla'));
  await page.getByLabel('Yeni şifre').fill('yepyeni-sifre-2');
  await page.getByRole('button', { name: 'Şifreyi kaydet' }).click();
  await expect(page.getByRole('main').getByRole('status')).toContainText('Şifren değişti.');

  await page.getByRole('link', { name: 'Giriş yap' }).click();
  await expect(page).toHaveURL('/giris');
  await page.getByLabel('E-posta').fill(email);
  await page.getByLabel('Şifre').fill('yepyeni-sifre-2');
  await page.getByRole('button', { name: 'Giriş yap' }).click();
  // Signed in; the account never did the welcome step, so that comes first.
  await expect(page).toHaveURL('/hosgeldin');
});

test('password reset answers the same way for an unknown address', async ({ page }) => {
  await page.goto('/sifre-sifirla');
  await page.getByLabel('E-posta').fill(uniqueEmail('ghost'));
  await page.getByRole('button', { name: 'Bağlantı gönder' }).click();
  await expect(page.getByRole('main').getByRole('status')).toContainText(
    'şifre yenileme bağlantısı gönderildi',
  );
});

test('an invalid verification link explains itself and offers a new one', async ({ page }) => {
  await page.goto(
    '/api/auth/verify-email?token=not-a-real-token&callbackURL=/eposta-dogrula?durum=tamam',
  );
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    'geçersiz ya da süresi dolmuş',
  );
  await expect(page.getByRole('button', { name: 'Yeni bağlantı gönder' })).toBeVisible();
});

test('auth pages have no horizontal overflow and a single h1', async ({ page }) => {
  for (const path of ['/giris', '/kayit', '/sifre-sifirla', '/eposta-dogrula']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `${path} overflows horizontally`).toBeLessThanOrEqual(0);
    await expect(page.locator('html')).toHaveAttribute('lang', 'tr');
  }
});

test('Google button starts the OAuth redirect', async ({ page }) => {
  await page.goto('/giris');
  const [request] = await Promise.all([
    page.waitForRequest((req) => req.url().includes('/api/auth/sign-in/social')),
    page.getByRole('button', { name: 'Google ile devam et' }).click(),
  ]);
  expect(request.method()).toBe('POST');
});
