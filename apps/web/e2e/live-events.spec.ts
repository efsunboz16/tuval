import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { createAccount, uniqueSurname } from './accounts';
import { makeLiveClub } from './platform-admin';

// Live events (ROADMAP 11.1, 11.2): a club admin picks the type, fills in the wizard and
// publishes (its event post reaches the club page); opens the lobby, which shows a QR
// code and a six-digit code; someone else signs in on another browser and joins with the
// code; the lobby lists them by itself (the live channel). The admin then runs the
// drawing and the guest's page follows without reloading. Screenshots of each step at
// both widths go with the report.

const HOUR = 60 * 60 * 1000;

// A small JPEG work: the photo and, standing in for the phone's correction, the same file.
const WORK = readFileSync(path.join(import.meta.dirname, 'fixtures', 'work.jpg'));
const workFile = {
  mime: 'image/jpeg',
  bytes: WORK.length,
  width: 800,
  height: 600,
  sha256: createHash('sha256').update(WORK).digest('hex'),
};

/** What the app does to send a live event's work (ROADMAP 11.3), as the person on `page`. */
async function sendWork(page: Page, eventId: string) {
  const headers = { origin: new URL(page.url()).origin };
  const begun = await page.request.post(`/api/v1/live-events/${eventId}/submissions`, {
    headers,
    data: { file: workFile, preview: workFile, suggestedCorners: null },
  });
  expect(begun.status()).toBe(201);
  const ticket = (await begun.json()) as {
    artworkId: string;
    upload: { url: string; headers: Record<string, string> };
    previewUpload: { url: string; headers: Record<string, string> };
  };
  for (const target of [ticket.upload, ticket.previewUpload]) {
    const put = await page.request.put(target.url, { headers: target.headers, data: WORK });
    expect(put.ok()).toBe(true);
  }
  const done = await page.request.post(`/api/v1/live-events/${eventId}/submissions/complete`, {
    headers,
    data: { artworkId: ticket.artworkId },
  });
  expect(done.status()).toBe(200);
}

/** "2026-06-09T18:30" in Istanbul (UTC+3), as the date fields take it. */
const istanbulInput = (date: Date) =>
  new Date(date.getTime() + 3 * HOUR).toISOString().slice(0, 16);

test('a live event is set up in the wizard, published, its lobby opened and joined by code', async ({
  page,
  browser,
  request,
}, testInfo) => {
  test.setTimeout(180_000);
  const shot = (name: string) =>
    page.screenshot({ path: testInfo.outputPath(`${name}.png`), fullPage: true });

  await createAccount(page, request, `Kurucu ${uniqueSurname('Can')}`, 'live-event-owner');
  const club = await makeLiveClub(page, `Çizim Kulübü ${uniqueSurname('Atolye')}`);

  // The type and title start the draft.
  await page.goto(`/kulupler/${club.slug}/yonetim/etkinlikler`);
  await expect(page.getByRole('radio', { name: 'Canlı çizim' })).toBeChecked();
  await shot('1-type');
  const title = `Canlı Çizim ${uniqueSurname('Natur')}`;
  await page.getByLabel('Etkinliğin adı').fill(title);
  await page.getByRole('button', { name: 'Taslağı başlat' }).click();
  await expect(page).toHaveURL(/\/yonetim\/etkinlikler\/[0-9a-f-]{36}$/);

  await page.getByLabel('Açıklama').fill('Bir saatte bir natürmort.\n\nKâğıt ve kalem bizden.');
  await page.getByLabel('Yer', { exact: true }).fill('Resim atölyesi');
  await shot('2-info');
  await page.getByRole('button', { name: 'Kaydet ve devam et' }).click();
  await expect(page).toHaveURL(/adim=kapsam/);
  await page.getByRole('radio', { name: 'Tüm kullanıcılar' }).check();
  await page.getByLabel('Kontenjan').fill('50');
  await page.getByLabel('Başlangıç').fill(istanbulInput(new Date(Date.now() + 24 * HOUR)));
  await shot('3-scope');
  await page.getByRole('button', { name: 'Kaydet ve devam et' }).click();
  await expect(page).toHaveURL(/adim=sureler/);
  await page.getByLabel('Çizim süresi (dakika)').fill('40');
  await shot('4-durations');
  await page.getByRole('button', { name: 'Kaydet ve devam et' }).click();
  await expect(page).toHaveURL(/adim=onizleme/);
  const preview = page.locator('[data-slot=live-event-preview]');
  await expect(preview.getByText('Resim atölyesi')).toBeVisible();
  await expect(preview.getByText('40 dakika')).toBeVisible();
  await shot('5-preview');
  await page.getByRole('button', { name: 'Yayınla' }).click();
  await expect(page.locator('[data-slot=live-event-status]')).toHaveAttribute(
    'data-status',
    'published',
  );

  // Its event post is on the club page, with the way to join.
  await page.goto(`/kulupler/${club.slug}`);
  await expect(page.getByRole('link', { name: title }).first()).toBeVisible();
  await page.goto(`/kulupler/${club.slug}?sekme=etkinlikler`);
  await expect(page.locator('[data-slot=live-event-card]').getByText(title)).toBeVisible();

  // The lobby: a code and a QR code.
  await page.goto(`/kulupler/${club.slug}/yonetim/etkinlikler`);
  await page.getByRole('link', { name: title, exact: true }).click();
  await page.getByRole('link', { name: /Lobi/ }).click();
  await page.getByRole('button', { name: 'Lobiyi aç' }).click();
  const codeText = await page.locator('[data-slot=live-event-code]').getAttribute('aria-label');
  expect(codeText).toMatch(/^\d{6}$/);
  await expect(page.getByRole('img', { name: 'Etkinlik sayfasının QR kodu' })).toBeVisible();
  await shot('6-lobby');

  // Someone from outside the club joins with the code.
  const guest = await browser.newContext();
  const guestPage = await guest.newPage();
  await createAccount(guestPage, request, `Ressam ${uniqueSurname('Su')}`, 'live-event-guest');
  await guestPage.goto('/etkinlikler/katil');
  await guestPage.getByLabel('Katılım kodu').fill(codeText ?? '');
  await guestPage.getByRole('button', { name: 'Katıl' }).click();
  await expect(guestPage.getByRole('heading', { name: title })).toBeVisible();
  await expect(guestPage.getByText('Katıldın.')).toBeVisible();
  await guestPage.screenshot({ path: testInfo.outputPath('7-joined.png'), fullPage: true });

  // The lobby lists them without reloading.
  await expect(page.locator('[data-slot=live-event-participants] li')).toHaveCount(1, {
    timeout: 5_000,
  });
  await shot('8-lobby-joined');

  // The drawing starts; the guest's page shows it and the countdown, live.
  await page.getByRole('button', { name: 'Çizimi başlat' }).click();
  await page.getByRole('button', { name: 'Evet, başlat' }).click();
  const countdown = page.locator('[data-slot=live-event-countdown]');
  await expect(countdown).toHaveText(/^(40|39):\d\d$/);
  const guestStatus = guestPage.locator('[data-slot=live-event-status]');
  await expect(guestStatus).toHaveText('Çizim sürüyor', { timeout: 3_000 });
  await expect(guestPage.locator('[data-slot=live-event-countdown]')).toContainText(/(40|39):\d\d/);
  await expect(guestPage.getByRole('button', { name: 'Ayrıl' })).toHaveCount(0);
  await shot('9-drawing');
  await guestPage.screenshot({ path: testInfo.outputPath('10-guest-drawing.png'), fullPage: true });

  // A work comes in; the organiser's list shows it without reloading.
  const eventId = /etkinlikler\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? '';
  await sendWork(guestPage, eventId);
  const works = page.locator('[data-slot=live-event-submissions] li');
  await expect(works).toHaveCount(1, { timeout: 5_000 });
  await expect(page.locator('[data-slot=live-event-submissions]')).toContainText('1 / 1 gönderi');
  await shot('9b-submission');

  await page.getByRole('button', { name: 'Süreyi 5 dakika uzat' }).click();
  await expect(countdown).toHaveText(/^(45|44):\d\d$/);
  await expect(guestPage.locator('[data-slot=live-event-countdown]')).toContainText(
    /(45|44):\d\d/,
    { timeout: 3_000 },
  );
  await page.getByRole('button', { name: 'Çizimi şimdi bitir' }).click();
  await expect(guestStatus).toHaveText('Gönderim sürüyor', { timeout: 3_000 });
  await page.getByRole('button', { name: 'Gönderimi kapat' }).click();
  await expect(page.getByText('Gönderimler kapandı.', { exact: false })).toBeVisible();
  await expect(guestStatus).toHaveText('Gönderim kapandı', { timeout: 3_000 });
  await shot('11-closed');
  await guest.close();

  // Listed under the competitions (cached for a minute, so other events may show
  // before this one; the API tests check what is listed).
  await page.goto('/yarismalar#etkinlikler');
  await expect(page.locator('#etkinlikler [data-slot=live-event-card]').first()).toBeVisible();
  await page.locator('#etkinlikler').screenshot({ path: testInfo.outputPath('9-list.png') });
});
