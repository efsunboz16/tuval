import path from 'node:path';

import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';

import { createAccount, uniqueSurname } from './accounts';

// Competitions (ROADMAP 6.7): an admin fills in the wizard and publishes (its post reaches
// the magazine); a member enters with a work of their own, withdraws and enters again;
// after the deadline the jury places the entry and publishes the results, which put a
// results post in the magazine and a badge on the work's page. Works are uploaded through
// the development page (a DEV_WEB_UPLOAD build), and clubs must go live at once, as in CI.

const IMAGE = path.join(import.meta.dirname, 'fixtures', 'avatar.png');
const HOUR = 60 * 60 * 1000;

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

/** "2026-06-09T18:30" in Istanbul (UTC+3), as the date fields take it. */
const istanbulInput = (date: Date) =>
  new Date(date.getTime() + 3 * HOUR).toISOString().slice(0, 16);

/** A member of the club in a browser of their own, with one work on their portfolio. */
async function memberWithWork(
  browser: Browser,
  request: APIRequestContext,
  clubSlug: string,
  title: string,
) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await createAccount(page, request, `Ressam ${uniqueSurname('Su')}`, 'competition-artist');
  await page.goto(`/kulupler/${clubSlug}`);
  await page.getByRole('button', { name: 'Kulübe katıl' }).click();
  await expect(page.getByText('Bu kulüpte: Üye')).toBeVisible();

  await page.goto('/panel/eser-yukle');
  await page.getByLabel('Görsel').setInputFiles(IMAGE);
  await page.getByLabel('Eser adı').fill(title);
  await page.getByLabel('Teknik').selectOption({ label: 'Suluboya' });
  await page.getByLabel('Görünürlük').selectOption('profile');
  await page.getByRole('button', { name: 'Yükle' }).click();
  await expect(page.getByText(`“${title}” hazır.`)).toBeVisible({ timeout: 45_000 });
  return { context, page };
}

test('a competition is set up in the wizard, published, entered, judged and its results go out', async ({
  page,
  browser,
  request,
}) => {
  test.setTimeout(240_000);
  await createAccount(page, request, `Kurucu ${uniqueSurname('Can')}`, 'competition-owner');
  const club = await makeClub(page, `Desen Kulübü ${uniqueSurname('Atolye')}`);
  test.skip(club.status === 'pending', 'new clubs wait for approval in this environment');
  const origin = new URL(page.url()).origin;

  // The wizard: a draft from its title, then each step.
  await page.goto(`/kulupler/${club.slug}/yonetim/yarismalar`);
  const title = `Bahar Yarışması ${uniqueSurname('Kus')}`;
  await page.getByLabel('Yarışmanın adı').fill(title);
  await page.getByRole('button', { name: 'Taslağı başlat' }).click();
  await expect(page).toHaveURL(/\/yonetim\/yarismalar\/[0-9a-f-]{36}$/);
  const id = page.url().split('/').at(-1) ?? '';

  await page.getByLabel('Açıklama').fill('Kuşları konu alan çalışmalar.\n\nSonuçlar sergide.');
  await page.getByRole('button', { name: 'Kaydet ve devam et' }).click();
  await expect(page).toHaveURL(/adim=kurallar/);
  await page.getByLabel('Kurallar').fill('Kişi başı bir eser.\nSuluboya ya da guaj.');
  await page.getByLabel('Başvuruların açılışı').fill(istanbulInput(new Date(Date.now() - HOUR)));
  await page.getByLabel('Son başvuru').fill(istanbulInput(new Date(Date.now() + 24 * HOUR)));
  await page.getByRole('button', { name: 'Kaydet ve devam et' }).click();
  await expect(page).toHaveURL(/adim=kosullar/);
  await page.getByRole('checkbox', { name: 'Suluboya' }).check();
  await page.getByRole('button', { name: 'Kaydet ve devam et' }).click();
  await expect(page).toHaveURL(/adim=onizleme/);
  const preview = page.locator('[data-slot=competition-preview]');
  await expect(preview.getByText('Kişi başı bir eser.')).toBeVisible();
  await page.getByRole('button', { name: 'Yayınla' }).click();
  await expect(page.locator('[data-slot=competition-status]')).toHaveAttribute(
    'data-phase',
    'open',
  );

  const managed = (await (await page.request.get(`/api/v1/competitions/${id}/manage`)).json()) as {
    slug: string;
    updatedAt: string;
    postSlug: string;
  };
  const visitor = await browser.newContext();
  const reader = await visitor.newPage();
  await reader.goto(`/magazin/${managed.postSlug}`);
  await expect(reader.getByRole('heading', { name: title })).toBeVisible();
  await reader.getByRole('link', { name: 'Yarışmaya git' }).click();
  await expect(reader.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  await expect(reader.getByRole('link', { name: 'Giriş yap' })).toBeVisible();
  await visitor.close();

  // A member enters with their work, withdraws, and enters again.
  const workTitle = `Serçe ${uniqueSurname('Eser')}`;
  const member = await memberWithWork(browser, request, club.slug, workTitle);
  const competitionUrl = `/yarismalar/${managed.slug}`;
  await member.page.goto(competitionUrl);
  await expect(member.page.locator('[data-slot=countdown]')).toBeVisible();
  const enter = async () => {
    await member.page.getByRole('button', { name: 'Yarışmaya katıl' }).click();
    await member.page.getByRole('button', { name: `${workTitle} eserini seç` }).click();
    await member.page.getByLabel('Açıklama (isteğe bağlı)').fill('Pencereden, bir sabah.');
    await member.page.getByRole('button', { name: 'Gönder' }).click();
    await expect(member.page.getByText('Katılımın alındı')).toBeVisible();
  };
  await enter();
  const mine = member.page.locator('[data-slot=own-entries]');
  await expect(mine.getByText(workTitle)).toBeVisible();
  await expect(member.page.locator('[data-slot=entry-blocked]')).toHaveText(
    'Bu yarışmaya gönderebileceğin kadar eser gönderdin.',
  );
  await member.page.getByRole('button', { name: `${workTitle} katılımını geri çek` }).click();
  await expect(member.page.getByText('Katılımın geri çekildi')).toBeVisible();
  await expect(mine).toHaveCount(0);
  await enter();

  // Once out, the deadline only moves later.
  const moved = await page.request.patch(`/api/v1/competitions/${id}`, {
    headers: { origin },
    data: {
      expectedUpdatedAt: managed.updatedAt,
      submissionDeadline: new Date(Date.now() + HOUR).toISOString(),
    },
  });
  expect(moved.status()).toBe(409);

  // Judging: a second competition whose deadline is seconds away, set up through the API.
  const late = await page.request.post(`/api/v1/clubs/${club.slug}/competitions`, {
    headers: { origin },
    data: { title: `Kısa Yarışma ${uniqueSurname('Kus')}` },
  });
  const short = (await late.json()) as { id: string; slug: string; updatedAt: string };
  const filled = await page.request.patch(`/api/v1/competitions/${short.id}`, {
    headers: { origin },
    data: {
      expectedUpdatedAt: short.updatedAt,
      description: 'Kısa süreli bir yarışma.',
      startsAt: new Date(Date.now() - HOUR).toISOString(),
      submissionDeadline: new Date(Date.now() + 25_000).toISOString(),
    },
  });
  expect(filled.status()).toBe(200);
  expect(
    (
      await page.request.post(`/api/v1/competitions/${short.id}/publish`, { headers: { origin } })
    ).status(),
  ).toBe(200);
  await member.page.goto(`/yarismalar/${short.slug}`);
  await member.page.getByRole('button', { name: 'Yarışmaya katıl' }).click();
  await member.page.getByRole('button', { name: `${workTitle} eserini seç` }).click();
  await member.page.getByRole('button', { name: 'Gönder' }).click();
  await expect(member.page.getByText('Katılımın alındı')).toBeVisible();

  const jury = `/kulupler/${club.slug}/yonetim/yarismalar/${short.id}/juri`;
  await expect(async () => {
    await page.goto(jury);
    await expect(page.locator('[data-slot=jury-board]')).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 60_000 });

  // Shortlisted, placed, published.
  const card = page.locator('[data-slot=jury-entry]', { hasText: workTitle });
  await card.getByRole('button', { name: 'Kısa listeye al' }).click();
  await expect(card).toHaveAttribute('data-shortlisted', 'true');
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

  // The results on the competition's page, in the magazine, and on the work.
  await member.page.goto(`/yarismalar/${short.slug}`);
  const winners = member.page.locator('[data-slot=competition-winners]');
  await expect(winners.getByText(workTitle)).toBeVisible();
  await member.page.getByRole('link', { name: 'Sonuç yazısını oku' }).click();
  await expect(member.page.getByText('Birincilik').first()).toBeVisible();
  await member.page.goto(`/yarismalar/${short.slug}`);
  await winners
    .getByRole('link', { name: new RegExp(workTitle) })
    .first()
    .click();
  await expect(member.page.getByRole('link', { name: /Birincilik/ })).toBeVisible();
  await member.context.close();
});
