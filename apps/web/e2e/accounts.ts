import { expect, type APIRequestContext, type Page } from '@playwright/test';

import { linkFromEmail, uniqueEmail } from './mailpit';

export const PASSWORD = 'cok-gizli-sifre-1';

/**
 * The surname with a run-unique letter suffix ("Kaya" → "Kayaqmfzx"). Usernames are
 * generated from the name and fall back to `sanatci…` after 40 taken candidates, so a
 * test that checks the generated username needs a name no earlier run has used.
 */
export function uniqueSurname(surname: string): string {
  const letters = Array.from({ length: 6 }, () =>
    String.fromCharCode(97 + Math.floor(Math.random() * 26)),
  ).join('');
  return `${surname}${letters}`;
}

/**
 * Signs up through the UI and opens the verification link, which signs the user in.
 * Leaves the page on "E-posta adresin doğrulandı"; the welcome step is still ahead.
 */
export async function signUpVerified(
  page: Page,
  request: APIRequestContext,
  name: string,
  prefix = 'account',
  { minor = false }: { minor?: boolean } = {},
): Promise<string> {
  const email = uniqueEmail(prefix);
  await page.goto('/kayit');
  await page.getByLabel('Ad soyad').fill(name);
  await page.getByLabel('E-posta').fill(email);
  await page.getByLabel('Şifre').fill(PASSWORD);
  await page.getByLabel('Kullanım şartlarını kabul ediyorum.').check();
  await page.getByLabel('KVKK aydınlatma metnini okudum.').check();
  if (minor) {
    await page.getByLabel('18 yaşından küçüğüm.').check();
    await page.getByLabel('Velimin bu hesabı açmama izni var.').check();
  }
  await page.getByRole('button', { name: 'Hesap oluştur' }).click();
  await expect(page).toHaveURL('/eposta-dogrula');
  await page.goto(await linkFromEmail(request, email, 'E-posta adresini doğrula'));
  await expect(page.getByRole('heading', { name: 'E-posta adresin doğrulandı' })).toBeVisible();
  return email;
}

/** From the verified page: continue to /hosgeldin and accept the defaults. Returns the username. */
export async function finishWelcome(page: Page): Promise<string> {
  await page.getByRole('link', { name: 'Devam et' }).click();
  await expect(page).toHaveURL('/hosgeldin');
  const username = await page.getByLabel('Kullanıcı adı').inputValue();
  await page.getByRole('button', { name: 'Portfolyoma git' }).click();
  // Saving, then rendering the portfolio (compiled on first visit in dev).
  await expect(page).toHaveURL(`/@${username}`, { timeout: 15_000 });
  return username;
}

/** A verified account that has been through the welcome step; the page is signed in. */
export async function createAccount(
  page: Page,
  request: APIRequestContext,
  name: string,
  prefix = 'account',
  options: { minor?: boolean } = {},
): Promise<{ email: string; username: string }> {
  const email = await signUpVerified(page, request, name, prefix, options);
  const username = await finishWelcome(page);
  return { email, username };
}
