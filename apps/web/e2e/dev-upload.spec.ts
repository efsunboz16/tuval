import path from 'node:path';

import { expect, test } from '@playwright/test';

import { createAccount, uniqueSurname } from './accounts';

// Development web upload (ROADMAP 4.5). The page exists only in builds made with
// DEV_WEB_UPLOAD=true (CI's end-to-end build sets it); without it this file is skipped.

const IMAGE = path.join(import.meta.dirname, 'fixtures', 'avatar.png');

test.skip(process.env.DEV_WEB_UPLOAD !== 'true', 'needs a build with DEV_WEB_UPLOAD=true');

test('an artist uploads a work from the browser and sees it processed', async ({
  page,
  request,
}) => {
  await createAccount(page, request, `Deniz ${uniqueSurname('Ak')}`, 'devupload');

  await page.goto('/panel');
  await page.getByRole('link', { name: 'Geliştirme: eser yükle' }).click();
  await expect(page).toHaveURL('/panel/eser-yukle');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Eser yükle (geliştirme)' }),
  ).toBeVisible();

  await page.getByLabel('Görsel').setInputFiles(IMAGE);
  await page.getByLabel('Eser adı').fill('Kıyıda Sabah');
  await page.getByLabel('Teknik').selectOption({ label: 'Suluboya' });
  await page.getByLabel('Görünürlük').selectOption('public');

  // Showing a work in the public gallery needs the artist's explicit consent.
  await page.getByRole('button', { name: 'Yükle' }).click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Genel galeride göstermek için izin' }),
  ).toBeVisible();
  await page.getByLabel('Bu eserin genel galeride gösterilmesine izin veriyorum.').check();
  await page.getByRole('button', { name: 'Yükle' }).click();

  // Draft → PUT to storage → complete → the pipeline (worker runs inside the API).
  await expect(page.getByText('“Kıyıda Sabah” hazır.')).toBeVisible({ timeout: 45_000 });
  const preview = page.getByRole('img', { name: 'Kıyıda Sabah' });
  await expect(preview).toBeVisible();
  await expect
    .poll(() => preview.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);

  // Narrowest width: the form never scrolls sideways.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
