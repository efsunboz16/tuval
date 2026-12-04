import path from 'node:path';

import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { createAccount, uniqueSurname } from './accounts';

// Adding a work from the browser (ROADMAP 12.1): "Eser ekle" offers this device first;
// the photo goes up as a raw draft, the server digitizes it, the artist accepts the result
// and the work hangs in the portfolio. Without the server the photo can go as it is.

const WORK = path.join(import.meta.dirname, 'fixtures', 'work.jpg');

const A11Y_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function expectAccessible(page: Page) {
  const result = await new AxeBuilder({ page }).include('main').withTags(A11Y_TAGS).analyze();
  expect(result.violations.map((v) => v.id)).toEqual([]);
}

/** From the panel's "Eser ekle" to the review, with `title` on the label. */
async function startUpload(page: Page, title: string) {
  let sessions = 0;
  page.on('request', (req) => {
    if (req.method() === 'POST' && req.url().endsWith('/api/v1/upload-sessions')) sessions++;
  });

  await page.goto('/panel/eserler');
  await page.getByRole('main').getByRole('button', { name: 'Eser ekle' }).click();
  const dialog = page.getByRole('dialog', { name: 'Eser ekle' });
  await dialog.getByRole('link', { name: /^Bu cihazdan ekle/ }).click();
  await expect(page).toHaveURL('/panel/eser-ekle');
  await expect(dialog).toBeHidden();
  // Choosing this device opens no code for the app.
  expect(sessions).toBe(0);

  await expect(page.getByRole('heading', { level: 1, name: 'Eser ekle' })).toBeVisible();
  await expectAccessible(page);
  await page.locator('[data-slot=photo-file]').setInputFiles(WORK);

  await expect(page.getByRole('heading', { level: 2, name: 'Bilgiler' })).toBeFocused();
  await expect(page.getByRole('img', { name: 'Seçtiğin fotoğraf' })).toBeVisible();
  // The shared rules (checkDraft): a title and a medium are needed.
  await page.getByRole('button', { name: 'Devam' }).click();
  await expect(page.getByText('Eser adı 1 ile 120 karakter arasında olmalı.')).toBeVisible();
  await expect(page.getByText('Eserin tekniğini seç.')).toBeVisible();
  await expect(page.getByLabel('Eser adı')).toBeFocused();
  await expectAccessible(page);

  await page.getByLabel('Eser adı').fill(title);
  await page.getByLabel('Teknik').selectOption({ label: 'Suluboya' });
  await page.getByLabel('Yükseklik').fill('30');
  await page.getByLabel('Genişlik').fill('40');
  await page.getByRole('button', { name: 'Devam' }).click();
}

test('a work added in the browser is digitized on the server and hangs in the portfolio', async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const { username } = await createAccount(
    page,
    request,
    `Selin ${uniqueSurname('Ay')}`,
    'webupload',
  );
  await startUpload(page, 'Liman Işıkları');

  const accept = page.getByRole('button', { name: 'Bu hâliyle ekle' });
  const unavailable = page.getByText('Şu an sunucuda düzeltme yapılamıyor');
  await expect(accept.or(unavailable)).toBeVisible({ timeout: 100_000 });
  test.skip(await unavailable.isVisible(), 'no digitizer here; the next test covers this case');

  await expect(
    page.getByRole('img', { name: '“Liman Işıkları”, sunucunun düzelttiği hâliyle' }),
  ).toBeVisible();
  await expect(page.locator('[data-slot=digitize-verdict]')).toBeVisible();
  await expectAccessible(page);
  // The result fits the narrowest width: the page never scrolls sideways.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);

  // A quarter turn each way and back: the result turns in place, never cropped.
  const shown = page.locator('[data-slot=digitize-result] img');
  await page.getByRole('button', { name: 'Sağa döndür' }).click();
  await expect(shown).toHaveCSS('transform', /matrix\(0, 1, -1, 0/);
  await page.getByRole('button', { name: 'Sola döndür' }).click();
  await expect(shown).toHaveCSS('transform', /matrix\(1, 0, 0, 1/);

  // Leaving the review deletes the raw draft; going on makes a new one.
  const left = page.waitForRequest(
    (req) => req.method() === 'DELETE' && /\/api\/v1\/artworks\/[^/]+$/.test(req.url()),
  );
  await page.getByRole('button', { name: 'Bilgilere dön' }).click();
  await left;
  await expect(page.getByLabel('Eser adı')).toHaveValue('Liman Işıkları');
  await page.getByRole('button', { name: 'Devam' }).click();
  await expect(accept).toBeVisible({ timeout: 100_000 });

  await accept.click();
  await expect(page.getByRole('heading', { level: 2, name: 'Eser eklendi' })).toBeVisible();
  await expect(page.getByText('“Liman Işıkları” portfolyonda.')).toBeVisible({ timeout: 60_000 });

  await page.getByRole('link', { name: 'Portfolyona git' }).click();
  await expect(page).toHaveURL(`/@${username}`);
  await expect(
    page.getByRole('main').getByRole('link', { name: /^Liman Işıkları, / }),
  ).toBeVisible();
});

test('without the server the photo goes as it is, and the raw draft is deleted', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  await createAccount(page, request, `Bora ${uniqueSurname('Er')}`, 'webasis');
  // The server says it cannot digitize, as when no digitizer is set up.
  await page.route('**/api/v1/artworks/*/digitize', (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({
        error: { code: 'DIGITIZER_UNAVAILABLE', message: 'unavailable', details: {} },
      }),
    }),
  );
  await startUpload(page, 'Sisli Sabah');

  await expect(page.getByRole('main').getByRole('alert')).toHaveText(
    /Şu an sunucuda düzeltme yapılamıyor/,
  );
  const deleted = page.waitForRequest(
    (req) => req.method() === 'DELETE' && /\/api\/v1\/artworks\/[^/]+$/.test(req.url()),
  );
  await page.getByRole('button', { name: 'Fotoğrafı olduğu gibi ekle' }).click();
  await deleted;

  await expect(page.getByText('“Sisli Sabah” portfolyonda.')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('main').getByRole('link', { name: 'Eserlerim' }).click();
  await expect(page).toHaveURL('/panel/eserler');
  // One work: the raw draft did not stay behind.
  await expect(page.getByRole('main').getByText('Sisli Sabah')).toHaveCount(1);
});
