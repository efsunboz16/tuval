import { expect, test, type Browser, type Page } from '@playwright/test';

import { createAccount, uniqueSurname } from './accounts';

// Writing a club's posts (ROADMAP 6.5): a draft written and saved as it is typed,
// previewed, put out, made members-only, and a scheduled post put out by the worker. A
// club waiting for approval keeps its posts from readers, so these need clubs that go
// live at once, as in CI.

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

/** The post's address for readers, from the editor's own endpoint. */
async function readerPath(page: Page, postId: string) {
  const res = await page.request.get(`/api/v1/posts/${postId}/edit`);
  expect(res.status()).toBe(200);
  return `/magazin/${((await res.json()) as { slug: string }).slug}`;
}

/** A visitor, signed out, in a browser of their own. */
async function visitor(browser: Browser) {
  const context = await browser.newContext();
  return { context, page: await context.newPage() };
}

const editorUrl = /\/yonetim\/paylasimlar\/[0-9a-f-]{36}$/;

test('a post is written, saved as it is typed, previewed, put out and made members-only', async ({
  page,
  browser,
  request,
}) => {
  test.slow();
  await createAccount(page, request, `Yazar ${uniqueSurname('Su')}`, 'post-writer');
  const club = await makeClub(page, `Baskı Kulübü ${uniqueSurname('Atolye')}`);
  test.skip(club.status === 'pending', 'new clubs wait for approval in this environment');

  // From the club page into its posts, and a new draft.
  await page.goto(`/kulupler/${club.slug}`);
  await page.getByRole('link', { name: 'Kulübü yönet' }).click();
  await expect(page).toHaveURL(`/kulupler/${club.slug}/yonetim/paylasimlar`);
  await page.getByLabel('Başlık').fill('Bahar sergisi açılıyor');
  await page.getByRole('button', { name: 'Taslağı başlat' }).click();
  await expect(page).toHaveURL(editorUrl);
  const postId = page.url().split('/').at(-1) ?? '';

  // Typing is saved on its own, a few seconds later.
  const text = page.locator('[data-slot=post-editor] [role=textbox]');
  await text.click();
  await page.getByRole('button', { name: 'Ara başlık' }).click();
  await page.keyboard.type('Açılış');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Sergi cuma akşamı kulüp salonunda açılıyor.');
  const saved = page.locator('[data-slot=save-state]');
  await expect(saved).toHaveText('Kaydedilmemiş değişiklikler');
  await expect(saved).toHaveText('Kaydedildi', { timeout: 15_000 });

  // The preview shows what readers will get.
  await page.getByRole('button', { name: 'Önizle' }).click();
  const preview = page.locator('[data-slot=post-preview]');
  await expect(preview.getByRole('heading', { name: 'Açılış', level: 2 })).toBeVisible();
  await expect(preview.getByText('Sergi cuma akşamı kulüp salonunda açılıyor.')).toBeVisible();
  await page.getByRole('link', { name: 'Düzenlemeye dön' }).click();
  await expect(page).toHaveURL(editorUrl);

  // A visitor cannot read the draft; once it is out, they can.
  const path = await readerPath(page, postId);
  const outsider = await visitor(browser);
  expect((await outsider.page.goto(path))?.status()).toBe(404);

  await page.getByRole('button', { name: 'Şimdi yayınla' }).click();
  await expect(page.locator('[data-slot=post-status]')).toHaveAttribute('data-status', 'published');
  await expect(async () => {
    await outsider.page.goto(path);
    await expect(
      outsider.page.getByRole('heading', { name: 'Bahar sergisi açılıyor' }),
    ).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 10_000 });

  // Members only.
  await page.getByText('Yalnızca üyeler', { exact: true }).click();
  await expect(saved).toHaveText('Kaydedilmemiş değişiklikler');
  await expect(saved).toHaveText('Kaydedildi', { timeout: 15_000 });
  // Gone for the visitor at once: the API refuses it; the web's cached page is told to
  // refresh where the revalidation secret is set (as in CI).
  const api = `/api/v1${path.replace('/magazin', '/posts')}`;
  expect((await outsider.page.request.get(api)).status()).toBe(404);
  if (process.env.REVALIDATE_SECRET) {
    await expect(async () => {
      expect((await outsider.page.goto(path))?.status()).toBe(404);
    }).toPass({ timeout: 10_000 });
  }

  // The list shows it, out and for members.
  await page.getByRole('link', { name: 'Paylaşımlara dön' }).click();
  const row = page.locator('[data-slot=managed-post]', { hasText: 'Bahar sergisi açılıyor' });
  await expect(row.getByText('Yayında')).toBeVisible();
  await expect(row.getByText('Yalnızca üyelere')).toBeVisible();
  await outsider.context.close();
});

test('a scheduled post goes out by itself when its time comes', async ({
  page,
  browser,
  request,
}) => {
  test.slow();
  await createAccount(page, request, `Yazar ${uniqueSurname('Gök')}`, 'post-scheduler');
  const club = await makeClub(page, `Afiş Kulübü ${uniqueSurname('Atolye')}`);
  test.skip(club.status === 'pending', 'new clubs wait for approval in this environment');
  const origin = new URL(page.url()).origin;

  const created = await page.request.post(`/api/v1/clubs/${club.slug}/posts`, {
    headers: { origin },
    data: { type: 'announcement', title: 'Atölye saatleri değişti' },
  });
  expect(created.status()).toBe(201);
  const { id, slug } = (await created.json()) as { id: string; slug: string };

  // The editor offers scheduling; the test sets a time seconds away through the API.
  await page.goto(`/kulupler/${club.slug}/yonetim/paylasimlar/${id}`);
  await page.getByRole('button', { name: 'Zamanla' }).click();
  await expect(page.getByRole('textbox', { name: 'Yayın zamanı' })).toBeVisible();
  const scheduled = await page.request.post(`/api/v1/posts/${id}/schedule`, {
    headers: { origin },
    data: { publishAt: new Date(Date.now() + 5_000).toISOString() },
  });
  expect(scheduled.status()).toBe(200);

  const reader = await visitor(browser);
  expect((await reader.page.goto(`/magazin/${slug}`))?.status()).toBe(404);
  // The queued job (or the every-minute sweep) puts it out.
  await expect
    .poll(async () => (await reader.page.request.get(`/api/v1/posts/${slug}`)).status(), {
      timeout: 90_000,
      intervals: [2_000],
    })
    .toBe(200);
  await reader.page.goto(`/magazin/${slug}`);
  await expect(reader.page.getByRole('heading', { name: 'Atölye saatleri değişti' })).toBeVisible();
  await reader.context.close();
});
