import path from 'node:path';

import { expect, test, type APIRequestContext, type Browser } from '@playwright/test';

import { createAccount, uniqueSurname } from './accounts';
import { grantPlatformRole } from './platform-admin';

// Phase 6 acceptance (ROADMAP 6.9): A makes a club → a platform admin approves it → A
// makes an invite → B joins with it → A publishes a competition → B enters a work → the
// deadline passes → A publishes the results → B is notified, the badge is on B's work in
// their portfolio, and the results are in the magazine. Works are uploaded through the
// development page (a DEV_WEB_UPLOAD build). With CLUB_REQUIRES_APPROVAL off the club is
// live at once and the approval step has nothing to do.

const IMAGE = path.join(import.meta.dirname, 'fixtures', 'avatar.png');
const HOUR = 60 * 60 * 1000;

test.skip(process.env.DEV_WEB_UPLOAD !== 'true', 'needs a build with DEV_WEB_UPLOAD=true');

async function person(browser: Browser, request: APIRequestContext, name: string, prefix: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const account = await createAccount(page, request, name, prefix);
  return { context, page, ...account };
}

test('from a new club to a badge on the winner’s portfolio', async ({ page, browser, request }) => {
  test.setTimeout(300_000);

  // A makes a club.
  await createAccount(page, request, `Kurucu ${uniqueSurname('Tan')}`, 'phase6-a');
  const origin = new URL(page.url()).origin;
  const clubName = `Gravür Kulübü ${uniqueSurname('Atolye')}`;
  await page.goto('/kulupler/yeni');
  await page.getByLabel('Kulübün adı').fill(clubName);
  await page.getByLabel('Okul ya da topluluk').fill('Işıklar Anadolu Lisesi');
  await page.getByLabel('Okul türü').selectOption('lise');
  await page.getByLabel('Şehir').fill('Eskişehir');
  await page.getByLabel('Yalnızca davetle').check();
  await page.getByRole('button', { name: 'Kulübü kur' }).click();
  await expect(page.getByRole('heading', { level: 1, name: clubName })).toBeVisible({
    timeout: 15_000,
  });
  const slug = new URL(page.url()).pathname.split('/').at(-1) ?? '';
  const pending = await page.getByText('Onay bekliyor').isVisible();

  // A platform admin approves it.
  const admin = await person(browser, request, `Yönetici ${uniqueSurname('Er')}`, 'phase6-admin');
  grantPlatformRole(admin.email, 'admin');
  await admin.page.goto(`/admin/kulupler?q=${encodeURIComponent(clubName)}`);
  const row = admin.page.locator('[data-slot=admin-club]', { hasText: clubName });
  if (pending) {
    await expect(row).toHaveAttribute('data-status', 'pending');
    await row.getByRole('button', { name: 'Onayla' }).click();
  }
  await expect(row).toHaveAttribute('data-status', 'active');
  await page.goto(`/kulupler?q=${encodeURIComponent(clubName)}`);
  await expect(
    page.locator('[data-slot=club-list]').getByRole('link', { name: clubName }),
  ).toBeVisible();

  // A makes an invite; B joins with it.
  await page.goto(`/kulupler/${slug}/yonetim/davetler`);
  await page.getByLabel('Etiket').fill('Bahar dönemi');
  await page.getByRole('button', { name: 'Bağlantı oluştur' }).click();
  await expect(page.getByText('Bağlantı hazır; listenin başında.')).toBeVisible();
  const inviteUrl = await page
    .getByRole('article', { name: 'Bahar dönemi' })
    .getByLabel('Davet bağlantısı')
    .inputValue();

  const bName = `Ressam ${uniqueSurname('Su')}`;
  const b = await person(browser, request, bName, 'phase6-b');
  await b.page.goto(new URL(inviteUrl).pathname);
  await b.page.getByRole('button', { name: 'Kulübe katıl' }).click();
  await expect(b.page.getByText('Bu kulüpte: Üye')).toBeVisible();

  // B has a work of their own.
  const workTitle = `Kumru ${uniqueSurname('Eser')}`;
  await b.page.goto('/panel/eser-yukle');
  await b.page.getByLabel('Görsel').setInputFiles(IMAGE);
  await b.page.getByLabel('Eser adı').fill(workTitle);
  await b.page.getByLabel('Teknik').selectOption({ label: 'Suluboya' });
  await b.page.getByLabel('Görünürlük').selectOption('profile');
  await b.page.getByRole('button', { name: 'Yükle' }).click();
  await expect(b.page.getByText(`“${workTitle}” hazır.`)).toBeVisible({ timeout: 45_000 });

  // A publishes a members' competition whose deadline is seconds away.
  const title = `Gece Yarışması ${uniqueSurname('Kus')}`;
  const draft = await page.request.post(`/api/v1/clubs/${slug}/competitions`, {
    headers: { origin },
    data: { title },
  });
  expect(draft.status()).toBe(201);
  const competition = (await draft.json()) as { id: string; slug: string; updatedAt: string };
  const filled = await page.request.patch(`/api/v1/competitions/${competition.id}`, {
    headers: { origin },
    data: {
      expectedUpdatedAt: competition.updatedAt,
      description: 'Geceyi konu alan çalışmalar.',
      startsAt: new Date(Date.now() - HOUR).toISOString(),
      submissionDeadline: new Date(Date.now() + 30_000).toISOString(),
    },
  });
  expect(filled.status()).toBe(200);
  const published = await page.request.post(`/api/v1/competitions/${competition.id}/publish`, {
    headers: { origin },
  });
  expect(published.status()).toBe(200);
  const { slug: competitionSlug } = (await published.json()) as { slug: string };

  // B enters the work.
  await b.page.goto(`/yarismalar/${competitionSlug}`);
  await b.page.getByRole('button', { name: 'Yarışmaya katıl' }).click();
  await b.page.getByRole('button', { name: `${workTitle} eserini seç` }).click();
  await b.page.getByRole('button', { name: 'Gönder' }).click();
  await expect(b.page.getByText('Katılımın alındı')).toBeVisible();

  // The deadline passes (the minute's sweep closes it); A judges and publishes.
  const jury = `/kulupler/${slug}/yonetim/yarismalar/${competition.id}/juri`;
  await expect(async () => {
    await page.goto(jury);
    await expect(page.locator('[data-slot=jury-board]')).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 90_000 });
  const card = page.locator('[data-slot=jury-entry]', { hasText: workTitle });
  await card.getByLabel('Sıra').fill('1');
  await card.getByLabel('Ödül').fill('Birincilik');
  await card.getByRole('button', { name: 'Kaydet' }).click();
  await expect(card.getByText('1. Birincilik')).toBeVisible();
  await page.getByRole('button', { name: 'Sonuçları yayınla' }).click();
  await page.getByRole('status').getByText('Sonuçlar yayınlansın mı?').waitFor();
  await page
    .locator('[data-slot=jury-board]')
    .getByRole('button', { name: 'Sonuçları yayınla' })
    .click();
  await expect(page.getByText('Sonuçlar yayınlandı.').first()).toBeVisible();

  // B is notified, with their award.
  await b.page.goto('/panel/bildirimler');
  const notice = b.page.locator('[data-slot=notification][data-type="competition.results"]', {
    hasText: title,
  });
  await expect(notice).toBeVisible();
  await expect(notice).toContainText('Birincilik');

  // The badge on B's work, reached from their portfolio.
  await b.page.goto(`/@${b.username}`);
  await b.page
    .getByRole('link', { name: new RegExp(workTitle) })
    .first()
    .click();
  await expect(b.page.getByRole('link', { name: /Birincilik/ })).toBeVisible();

  // The results in the magazine, for anyone.
  const reader = await browser.newContext();
  const readerPage = await reader.newPage();
  await readerPage.goto('/magazin');
  const results = readerPage.getByRole('link', { name: new RegExp(title) }).first();
  await expect(results).toBeVisible();
  await results.click();
  await expect(readerPage.getByText('Birincilik').first()).toBeVisible();
  const resultsPath = new URL(readerPage.url()).pathname;

  // The platform puts the results post in the seçki.
  await admin.page.goto(resultsPath);
  await admin.page.getByRole('button', { name: 'Seçkiye al' }).click();
  await expect(admin.page.getByRole('button', { name: 'Seçkiden çıkar' })).toBeVisible();
  await admin.page.goto('/admin/secki');
  await expect(
    admin.page
      .locator('[data-slot=featured-item]')
      .getByRole('link', { name: new RegExp(title) })
      .first(),
  ).toBeVisible();

  await reader.close();
  await b.context.close();
  await admin.context.close();
});
