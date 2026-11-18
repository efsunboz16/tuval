import path from 'node:path';

import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { createAccount, PASSWORD, uniqueSurname } from './accounts';

// The panel (ROADMAP 4.8): works, portfolio settings, profile and account.

const IMAGE = path.join(import.meta.dirname, 'fixtures', 'avatar.png');
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function upload(page: Page, title: string) {
  await page.goto('/panel/eser-yukle');
  await page.getByLabel('Görsel').setInputFiles(IMAGE);
  await page.getByLabel('Eser adı').fill(title);
  await page.getByRole('button', { name: 'Yükle' }).click();
  await expect(page.getByText(`“${title}” hazır.`)).toBeVisible({ timeout: 45_000 });
}

/** Narrowest width (360px project): a panel page never scrolls sideways. */
async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

async function expectNoViolations(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { violations } = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  expect(violations.map((violation) => violation.id)).toEqual([]);
}

test('phase 4: the wall and hanging change on the live page, and a private work is gone', async ({
  page,
  request,
  browser,
}) => {
  test.skip(process.env.DEV_WEB_UPLOAD !== 'true', 'uploads through the development page');
  test.setTimeout(150_000);
  const { username } = await createAccount(page, request, `Ada ${uniqueSurname('Tez')}`, 'panel');
  await upload(page, 'Kıyıda Sabah');
  await upload(page, 'Akşam Işığı');

  // Settings, seen first in the preview, before anything is saved.
  await page.goto('/panel/portfolyo');
  await expectNoSidewaysScroll(page);
  await page.getByText('Viridyan', { exact: true }).click();
  await page.getByText('Göz hizası', { exact: true }).click();
  const preview = page.frameLocator('[data-slot="portfolio-preview"]');
  await expect(preview.locator('[data-page-wall="viridyan"]')).toHaveCount(1);
  await expect(preview.locator('[data-block="Gallery"]')).toHaveAttribute('data-hanging', 'line');

  const visitor = await browser.newPage();
  await visitor.goto(`/@${username}`);
  await expect(visitor.locator('[data-page-wall="viridyan"]')).toHaveCount(0);

  await page.getByRole('button', { name: 'Kaydet' }).click();
  await expect(page.getByText('Kaydedildi.')).toBeVisible();

  // The public page shows the change on its next request.
  await visitor.reload();
  await expect(visitor.locator('[data-page-wall="viridyan"]')).toHaveCount(1);
  await expect(visitor.locator('[data-block="Gallery"]')).toHaveAttribute('data-hanging', 'line');

  // A work made private answers 404 to everyone else.
  await visitor
    .locator('[data-block="Gallery"]')
    .getByRole('link')
    .filter({ has: visitor.getByRole('img', { name: /^Kıyıda Sabah, / }) })
    .click();
  await expect(visitor).toHaveURL(/\/kiyida-sabah-[a-z0-9]+$/);
  const workUrl = visitor.url();

  await page.goto('/panel/eserler');
  await page.getByRole('button', { name: 'Kıyıda Sabah eserini düzenle' }).click();
  const sheet = page.getByRole('dialog', { name: 'Kıyıda Sabah' });
  await sheet.getByLabel('Yalnızca ben').check();
  await sheet.getByRole('button', { name: 'Kaydet' }).click();
  await expect(page.getByText('“Kıyıda Sabah” kaydedildi.')).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Kıyıda Sabah' })).toContainText(
    'Yalnızca ben',
  );

  const res = await visitor.goto(workUrl);
  expect(res?.status()).toBe(404);
  // Its owner still sees it.
  expect((await page.goto(workUrl))?.status()).toBe(200);
  await visitor.close();
});

test('works are reordered with the buttons, edited, and deleted', async ({ page, request }) => {
  test.skip(process.env.DEV_WEB_UPLOAD !== 'true', 'uploads through the development page');
  test.setTimeout(150_000);
  const { username } = await createAccount(page, request, `Can ${uniqueSurname('Ilgın')}`, 'order');
  await upload(page, 'Bir');
  await upload(page, 'İki');

  // The sortable list renders on the server too; it must hydrate without a mismatch.
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.goto('/panel/eserler');
  const rows = page.locator('[data-slot="sortable-row"]');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('Bir');
  await expectNoSidewaysScroll(page);
  await expect(page.getByRole('button', { name: 'Bir: yukarı taşı' })).toBeDisabled();

  expect(errors.filter((text) => text.includes('hydrat'))).toEqual([]);

  await page.getByRole('button', { name: 'İki: yukarı taşı' }).click();
  await expect(page.getByText('“İki” taşındı.')).toBeVisible();
  await page.reload();
  await expect(rows.first()).toContainText('İki');
  await page.goto(`/@${username}`);
  await expect(page.locator('[data-block="Gallery"]').getByRole('img').first()).toHaveAttribute(
    'alt',
    /^İki, /,
  );

  // The label: wrong values are pointed out field by field, right ones saved.
  await page.goto('/panel/eserler');
  await page.getByRole('button', { name: 'Bir eserini düzenle' }).click();
  const sheet = page.getByRole('dialog', { name: 'Bir' });
  await sheet.getByLabel('Yükseklik').fill('kırk');
  await sheet.getByRole('button', { name: 'Kaydet' }).click();
  await expect(sheet.getByText('Santimetre olarak yaz')).toBeVisible();
  await sheet.getByLabel('Eser adı').fill('Kıyıda Sabah');
  await sheet.getByLabel('Yükseklik').fill('42,5');
  await sheet.getByLabel('Genişlik').fill('30');
  await sheet.getByLabel('Yıl').fill('2026');
  await sheet.getByLabel('Etiketler').fill('Deniz, sabah');
  await expectNoViolations(page);
  await sheet.getByRole('button', { name: 'Kaydet' }).click();
  await expect(page.getByText('“Kıyıda Sabah” kaydedildi.')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Kıyıda Sabah eserini düzenle' }).click();
  const edited = page.getByRole('dialog', { name: 'Kıyıda Sabah' });
  await expect(edited.getByLabel('Yükseklik')).toHaveValue('42,5');
  await expect(edited.getByLabel('Etiketler')).toHaveValue('deniz, sabah');

  // Going public asks for consent first.
  await edited.getByLabel('Herkese açık galeride').check();
  await edited.getByRole('button', { name: 'Kaydet' }).click();
  await expect(edited.getByText('izin kutusunu işaretle')).toBeVisible();

  await edited.getByRole('button', { name: 'Eseri sil' }).click();
  const confirm = page.getByRole('dialog', { name: '“Kıyıda Sabah” silinsin mi?' });
  await confirm.getByRole('button', { name: 'Eseri sil' }).click();
  await expect(page.getByText('“Kıyıda Sabah” silindi.')).toBeVisible();
  await expect(rows).toHaveCount(1);
});

test('blocks are hidden and reordered, and the profile feeds the page', async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(120_000);
  const name = `Eda ${uniqueSurname('Nur')}`;
  const { username } = await createAccount(page, request, name, 'profile');

  await page.goto('/panel/profil');
  await expectNoSidewaysScroll(page);
  await page.getByLabel('Unvan').fill('Resim öğrencisi');
  await page.getByLabel('Hakkında').fill('Kıyı kasabalarını suluboyayla çiziyorum.');
  await page.getByRole('button', { name: 'Bağlantı ekle' }).click();
  await page.getByLabel('Bağlantı 1 adı').fill('Web sitem');
  await page.getByLabel('Bağlantı 1 adresi').fill('http://ornek.com');
  await page.getByRole('button', { name: 'Kaydet' }).click();
  await expect(page.getByText('https:// ile başlamalı')).toBeVisible();
  await page.getByLabel('Bağlantı 1 adresi').fill('https://ornek.com');
  await page.getByRole('button', { name: 'Kaydet' }).click();
  await expect(page.getByText('Profilin kaydedildi.')).toBeVisible();

  // Blocks: About first, Contact hidden.
  await page.goto('/panel/portfolyo');
  for (let step = 0; step < 4; step += 1) {
    const up = page.getByRole('button', { name: 'Hakkında: yukarı taşı' });
    if (await up.isDisabled()) break;
    await up.click();
  }
  await page.getByRole('switch', { name: 'İletişim' }).click();
  await page.getByRole('button', { name: 'Kaydet' }).click();
  await expect(page.getByText('Kaydedildi.')).toBeVisible();

  const visitor = await browser.newPage();
  await visitor.goto(`/@${username}`);
  await expect(visitor.getByText('Resim öğrencisi')).toBeVisible();
  await expect(visitor.getByText('Kıyı kasabalarını suluboyayla çiziyorum.')).toBeVisible();
  const blocks = await visitor
    .locator('[data-block]')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-block')));
  expect(blocks[0]).toBe('About');
  expect(blocks).not.toContain('Contact');
  await visitor.close();
});

test('the password is changed, and a deletion request hides the page until it is taken back', async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(120_000);
  const { username } = await createAccount(page, request, `Su ${uniqueSurname('Gün')}`, 'hesap');

  await page.goto('/panel/hesap');
  await expectNoSidewaysScroll(page);
  await page.getByLabel('Şu anki şifre').fill('yanlis-sifre-1');
  await page.getByLabel('Yeni şifre').fill('yepyeni-sifre-2');
  await page.getByRole('button', { name: 'Şifreyi değiştir' }).click();
  await expect(page.getByText('Şu anki şifre doğru değil.')).toBeVisible();
  await page.getByLabel('Şu anki şifre').fill(PASSWORD);
  await page.getByLabel('Yeni şifre').fill('yepyeni-sifre-2');
  await page.getByRole('button', { name: 'Şifreyi değiştir' }).click();
  await expect(page.getByText('Şifren değişti.')).toBeVisible();

  await page.getByRole('button', { name: 'Hesabımı sil' }).click();
  const dialog = page.getByRole('dialog', { name: 'Hesabın silinsin mi?' });
  await dialog.getByLabel(/Onaylamak için kullanıcı adını yaz/).fill('baska.biri');
  await dialog.getByRole('button', { name: 'Hesabımı sil' }).click();
  await expect(dialog.getByText('kullanıcı adınla aynı değil')).toBeVisible();
  await dialog.getByLabel(/Onaylamak için kullanıcı adını yaz/).fill(username);
  await dialog.getByRole('button', { name: 'Hesabımı sil' }).click();
  await expect(page.getByText(/tarihinde kalıcı olarak silinecek/)).toBeVisible();
  // Every panel page says so.
  await page.goto('/panel');
  await expect(page.getByRole('status').filter({ hasText: 'tarihinde silinecek' })).toBeVisible();

  const visitor = await browser.newPage();
  expect((await visitor.goto(`/@${username}`))?.status()).toBe(404);

  await page.goto('/panel/hesap');
  await page.getByRole('button', { name: 'Silme isteğini geri al' }).click();
  await expect(page.getByRole('button', { name: 'Hesabımı sil' })).toBeVisible();
  expect((await visitor.goto(`/@${username}`))?.status()).toBe(200);
  await visitor.close();
});
