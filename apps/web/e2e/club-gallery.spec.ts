import path from 'node:path';

import { expect, test, type Browser, type Page } from '@playwright/test';

import { createAccount, uniqueSurname } from './accounts';

// A club's gallery (ROADMAP 6.6): a member puts in their own work, a visitor sees it, the
// artist hides the work and it leaves the gallery, then the artist takes it out. Works
// are uploaded through the development page, so this needs a DEV_WEB_UPLOAD build; and a
// club that goes live at once, as in CI.

const IMAGE = path.join(import.meta.dirname, 'fixtures', 'avatar.png');

test.skip(process.env.DEV_WEB_UPLOAD !== 'true', 'needs a build with DEV_WEB_UPLOAD=true');

async function makeClub(page: Page, name: string) {
  const res = await page.request.post('/api/v1/clubs', {
    headers: { origin: new URL(page.url()).origin },
    data: {
      name,
      schoolName: 'Işıklar Anadolu Lisesi',
      schoolType: 'lise',
      city: 'Eskişehir',
      joinPolicy: 'open',
    },
  });
  expect(res.status()).toBe(201);
  return (await res.json()) as { slug: string; status: string };
}

async function visitor(browser: Browser) {
  const context = await browser.newContext();
  return { context, page: await context.newPage() };
}

test('a member puts a work in the club gallery; hidden or taken out, it leaves', async ({
  page,
  browser,
  request,
}) => {
  test.setTimeout(150_000);
  await createAccount(page, request, `Ressam ${uniqueSurname('Su')}`, 'gallery-artist');
  const club = await makeClub(page, `Suluboya Kulübü ${uniqueSurname('Atolye')}`);
  test.skip(club.status === 'pending', 'new clubs wait for approval in this environment');
  const galleryUrl = `/kulupler/${club.slug}?sekme=galeri`;

  // A work shown on the portfolio (not in the public gallery).
  const title = `Kulüp Eseri ${uniqueSurname('Eser')}`;
  await page.goto('/panel/eser-yukle');
  await page.getByLabel('Görsel').setInputFiles(IMAGE);
  await page.getByLabel('Eser adı').fill(title);
  await page.getByLabel('Teknik').selectOption({ label: 'Suluboya' });
  await page.getByLabel('Görünürlük').selectOption('profile');
  await page.getByRole('button', { name: 'Yükle' }).click();
  await expect(page.getByText(`“${title}” hazır.`)).toBeVisible({ timeout: 45_000 });

  // Into the club's gallery.
  await page.goto(galleryUrl);
  await expect(page.getByText('Galeride henüz eser yok. İlk eseri sen ekle.')).toBeVisible();
  await page.getByRole('button', { name: 'Eserlerini ekle' }).click();
  const put = page.getByRole('button', { name: `${title} eserini galeriye ekle` });
  await put.click();
  await expect(
    page.getByRole('button', { name: `${title} eserini galeriden çıkar` }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  const gallery = page.locator('[data-slot=club-gallery]');
  await expect(gallery.getByText(title)).toBeVisible();

  // A visitor sees it.
  const outsider = await visitor(browser);
  await outsider.page.goto(galleryUrl);
  await expect(outsider.page.locator('[data-slot=club-gallery]').getByText(title)).toBeVisible();
  await expect(outsider.page.getByRole('button', { name: /galeriden çıkar/ })).toHaveCount(0);

  // Hidden on the portfolio: gone from the gallery too.
  const mine = (await (await page.request.get('/api/v1/me/artworks')).json()) as {
    items: { id: string; title: string }[];
  };
  const work = mine.items.find((item) => item.title === title);
  const origin = new URL(page.url()).origin;
  const hidden = await page.request.patch(`/api/v1/artworks/${work?.id}`, {
    data: { visibility: 'private' },
    headers: { origin },
  });
  expect(hidden.status()).toBe(200);
  const api = `/api/v1/clubs/${club.slug}/artworks`;
  expect(((await (await outsider.page.request.get(api)).json()) as { items: [] }).items).toEqual([]);

  // Shown again, then taken out by the artist.
  await page.request.patch(`/api/v1/artworks/${work?.id}`, {
    data: { visibility: 'profile' },
    headers: { origin },
  });
  await page.goto(galleryUrl);
  await gallery.getByRole('button', { name: `${title} eserini galeriden çıkar` }).click();
  await expect(page.getByText('Galeride henüz eser yok. İlk eseri sen ekle.')).toBeVisible();
  await outsider.context.close();
});
