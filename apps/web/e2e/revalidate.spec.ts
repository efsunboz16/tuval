import path from 'node:path';

import { expect, test, type APIRequestContext } from '@playwright/test';

import { createAccount, uniqueSurname } from './accounts';

// On-demand revalidation (ROADMAP 5.7): the API tells the web which cached data a change
// made stale. The endpoint answers only with the secret both share; CI exports it, a
// local run without it skips the checks that need it.

const SECRET = process.env.REVALIDATE_SECRET;
/** Writes need the page's own origin (the API's CSRF check); playwright.config.ts's WEB_URL. */
const ORIGIN = 'http://localhost:3000';
const IMAGE = path.join(import.meta.dirname, 'fixtures', 'avatar.png');

const post = (request: APIRequestContext, body: unknown, secret?: string) =>
  request.post('/internal/revalidate', {
    data: body,
    headers: secret ? { authorization: `Bearer ${secret}` } : {},
  });

test('the endpoint refuses callers without the secret', async ({ request }) => {
  const res = await post(request, { tags: ['home'] });
  // 404 where no secret is configured: the endpoint does not exist there.
  expect([401, 404]).toContain(res.status());
  if (SECRET) {
    expect((await post(request, { tags: ['home'] }, `${SECRET}x`)).status()).toBe(401);
  }
});

test('the endpoint expires known tags and refuses others', async ({ request }) => {
  test.skip(!SECRET, 'REVALIDATE_SECRET is not set for this run');
  const ok = await post(request, { tags: ['home', 'gallery', 'home', 'profile:efsun'] }, SECRET);
  expect(ok.status()).toBe(200);
  expect(await ok.json()).toEqual({ revalidated: ['home', 'gallery', 'profile:efsun'] });

  for (const body of [{ tags: ['everything'] }, { tags: [] }, 'not json']) {
    expect((await post(request, body, SECRET)).status()).toBe(400);
  }
});

test('a work its artist hides leaves search and Keşfet at once', async ({ page, request }) => {
  test.skip(!SECRET, 'REVALIDATE_SECRET is not set for this run');
  test.skip(process.env.DEV_WEB_UPLOAD !== 'true', 'needs a build with DEV_WEB_UPLOAD=true');
  test.setTimeout(120_000);

  await createAccount(page, request, `Deniz ${uniqueSurname('Ak')}`, 'revalidate');
  const title = `Tazelenen ${uniqueSurname('Eser')}`;

  await page.goto('/panel/eser-yukle');
  await page.getByLabel('Görsel').setInputFiles(IMAGE);
  await page.getByLabel('Eser adı').fill(title);
  await page.getByLabel('Teknik').selectOption({ label: 'Suluboya' });
  await page.getByLabel('Görünürlük').selectOption('public');
  await page.getByLabel('Bu eserin genel galeride gösterilmesine izin veriyorum.').check();
  await page.getByRole('button', { name: 'Yükle' }).click();
  await expect(page.getByText(`“${title}” hazır.`)).toBeVisible({ timeout: 45_000 });

  // Seen, and so cached for a minute: search by its title, and Keşfet's newest works.
  const search = `/ara?q=${encodeURIComponent(title)}&tur=eserler`;
  // Only the hung works count: the search page repeats the query in its own text.
  const works = page.locator('[data-slot=grid-hang]').getByText(title, { exact: false });
  await page.goto(search);
  await expect(works.first()).toBeVisible();
  await page.goto('/kesfet?gorunum=izgara');
  await expect(works.first()).toBeVisible();

  // The artist hides it (the panel's call, made here directly).
  const mine = (await (await page.request.get('/api/v1/me/artworks')).json()) as {
    items: { id: string; title: string }[];
  };
  const work = mine.items.find((item) => item.title === title);
  expect(work).toBeDefined();
  const hidden = await page.request.patch(`/api/v1/artworks/${work?.id}`, {
    data: { visibility: 'profile' },
    headers: { origin: ORIGIN },
  });
  expect(hidden.status()).toBe(200);

  // Well within the cache's minute, both pages already leave it out.
  await expect(async () => {
    await page.goto(search);
    await expect(works).toHaveCount(0, { timeout: 500 });
  }).toPass({ timeout: 10_000 });
  await page.goto('/kesfet?gorunum=izgara');
  await expect(works).toHaveCount(0);
});
