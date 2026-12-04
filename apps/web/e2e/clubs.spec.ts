import path from 'node:path';

import { expect, test } from '@playwright/test';

import { createAccount, uniqueSurname } from './accounts';

// Club pages (ROADMAP 6.2): the directory, making a club, its page and its settings.
// With CLUB_REQUIRES_APPROVAL on (the default, CI too) a new club waits for approval and
// stays out of the directory (approval: admin.spec, phase6.spec). Both are checked as
// they come.

const LOGO = path.join(import.meta.dirname, 'fixtures', 'avatar.png');

test('the directory filters work without the script', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/kulupler');
  await expect(page.getByRole('heading', { level: 1, name: 'Kulüpler' })).toBeVisible();

  await page.getByLabel('Şehir').fill('Hiçbiryer');
  await page.getByLabel('Okul türü').selectOption('lise');
  await page.getByRole('button', { name: 'Göster' }).click();
  await expect(page).toHaveURL(/\/kulupler\?.*sehir=Hi%C3%A7biryer.*tur=lise/);
  await expect(page.getByText('Bu ölçütlere uyan kulüp yok.', { exact: false })).toBeVisible();
  await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', /noindex/);

  await page.getByRole('link', { name: 'Filtreleri temizle' }).click();
  await expect(page).toHaveURL('/kulupler');
  await context.close();
});

test('a club that does not exist, or that one may not see, is not found', async ({ page }) => {
  const res = await page.goto('/kulupler/boyle-bir-kulup-yok-zz9z');
  expect(res?.status()).toBe(404);
  // Club management needs a session.
  await page.goto('/kulupler/yeni');
  await expect(page).toHaveURL(/\/giris\?sonra=%2Fkulupler%2Fyeni/);
});

test('a verified user makes a club, gives it a logo and finds it', async ({ page, request }) => {
  test.slow();
  await createAccount(page, request, `Kurucu ${uniqueSurname('Deniz')}`, 'club-owner');

  await page.goto('/kulupler');
  await page.getByRole('link', { name: 'Kulüp kur' }).first().click();
  await expect(page).toHaveURL('/kulupler/yeni');

  // The form checks before sending.
  await page.getByRole('button', { name: 'Kulübü kur' }).click();
  await expect(page.getByText('Kulübün adı 2 ile 80 karakter arasında olmalı.')).toBeVisible();

  const name = `Renk Kulübü ${uniqueSurname('Atolye')}`;
  await page.getByLabel('Kulübün adı').fill(name);
  await page.getByLabel('Okul ya da topluluk').fill('Işıklar Anadolu Lisesi');
  await page.getByLabel('Okul türü').selectOption('lise');
  await page.getByLabel('Şehir').fill('Eskişehir');
  await page.getByLabel('Açıklama').fill('Cuma öğleden sonra resim atölyesi.');
  await page.getByLabel('Herkes katılabilir').check();
  await page.getByRole('button', { name: 'Kulübü kur' }).click();

  await expect(page).toHaveURL(/\/kulupler\/renk-kulubu-atolye[a-z]+-[a-z0-9]{4}$/, {
    timeout: 15_000,
  });
  const clubUrl = new URL(page.url()).pathname;
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(page.getByText('Bu kulüpte: Sahibi')).toBeVisible();
  await expect(page.getByText('Herkes katılabilir')).toBeVisible();
  const pending = await page.getByText('Onay bekliyor').isVisible();

  // The directory shows it first, among one's own clubs, with one's role.
  await page.goto('/kulupler');
  const mine = page.locator('[data-slot=my-clubs]');
  await expect(mine.getByRole('link', { name })).toBeVisible();
  await expect(mine.getByText('Sahibi')).toBeVisible();
  await page.goto(clubUrl);

  // Its members tab lists the owner.
  await page.getByRole('link', { name: 'Üyeler' }).click();
  await expect(page).toHaveURL(`${clubUrl}?sekme=uyeler`);
  await expect(page.locator('[data-slot=club-members] [data-slot=profile-card]')).toHaveCount(1);

  // Settings: a logo, then a new description.
  await page.getByRole('link', { name: 'Kulübü yönet' }).click();
  await expect(page).toHaveURL(`${clubUrl}/yonetim/paylasimlar`);
  await page.getByRole('link', { name: 'Ayarlar' }).click();
  await expect(page).toHaveURL(`${clubUrl}/yonetim/ayarlar`);
  await page.locator('[data-slot=club-logo-upload] input[type=file]').setInputFiles(LOGO);
  await expect(page.getByText('Görsel kaydedildi.')).toBeVisible({ timeout: 15_000 });
  await page.getByLabel('Açıklama').fill('Cuma öğleden sonra resim ve baskı atölyesi.');
  await page.getByRole('button', { name: 'Kaydet' }).click();
  await expect(page.getByText('Kulübün bilgileri kaydedildi.')).toBeVisible();

  await page.getByRole('link', { name: 'Kulüp sayfasına dön' }).click();
  await expect(page.getByText('Cuma öğleden sonra resim ve baskı atölyesi.')).toBeVisible();
  await expect(page.getByRole('img', { name: `${name} logosu` })).toBeVisible();

  // Listed once live; a club waiting for approval is not.
  await page.goto(`/kulupler?q=${encodeURIComponent(name)}`);
  const listed = page.locator('[data-slot=club-list]').getByRole('link', { name });
  if (pending) {
    await expect(page.getByText('Bu ölçütlere uyan kulüp yok.', { exact: false })).toBeVisible();
  } else {
    await expect(listed).toBeVisible();
    await page.goto(`/ara?q=${encodeURIComponent(name)}&tur=kulupler`);
    await expect(page.locator('[data-slot=club-list]').getByRole('link', { name })).toBeVisible();
  }
});

test('someone outside a club cannot manage it', async ({ page, request }) => {
  await page.goto('/kulupler');
  const first = page.locator('[data-slot=club-list] a').first();
  test.skip((await first.count()) === 0, 'no listed clubs in this database');
  const href = await first.getAttribute('href');
  await createAccount(page, request, `Ziyaretçi ${uniqueSurname('Ece')}`, 'club-visitor');
  await page.goto(href!);
  await expect(page.getByRole('link', { name: 'Kulübü yönet' })).toHaveCount(0);
  const res = await page.goto(`${href}/yonetim/ayarlar`);
  expect(res?.status()).toBe(404);
});
