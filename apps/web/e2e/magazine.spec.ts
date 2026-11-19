import { expect, test, type Page } from '@playwright/test';

// The magazine (ROADMAP 5.5): /magazin with its type filter and cover layer, and a post's
// page. The database may be empty (CI) or seeded (locally), and the data is cached for a
// minute, so the checks hold for either.

const rows = 'ol > li';
const titles = 'ol h2 a';

test('the magazine lists posts or says it is empty, without overflowing', async ({ page }) => {
  await page.goto('/magazin');
  await expect(page.getByRole('heading', { level: 1, name: 'Magazin' })).toBeVisible();
  await expect(page.locator('header a[href="/magazin"][aria-current=page]')).toHaveCount(1);
  await expect(
    page.getByRole('navigation', { name: 'Tür' }).getByRole('link', { name: 'Tümü' }),
  ).toHaveAttribute('aria-current', 'page');

  if ((await page.locator(rows).count()) === 0) {
    await expect(page.getByText('Magazinde henüz yazı yok.', { exact: false })).toBeVisible();
  } else {
    await expect(page.locator(titles).first()).toHaveAttribute('href', /^\/magazin\/[^/]+$/);
  }

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBe(0);
});

test('the type filter is written to the URL and lists only that type', async ({ page }) => {
  await page.goto('/magazin');
  await page
    .getByRole('navigation', { name: 'Tür' })
    .getByRole('link', { name: 'Etkinlik' })
    .click();
  await expect(page).toHaveURL(/\/magazin\?tur=etkinlik$/);
  await expect(
    page.getByRole('navigation', { name: 'Tür' }).getByRole('link', { name: 'Etkinlik' }),
  ).toHaveAttribute('aria-current', 'page');

  const count = await page.locator(rows).count();
  if (count === 0) {
    await page.getByRole('link', { name: 'Tüm yazıları göster' }).click();
    await expect(page).toHaveURL(/\/magazin$/);
  } else {
    // Every row carries the type badge beside its date.
    await expect(page.locator(`${rows} [data-slot=badge]`)).toHaveText(
      Array(count).fill('Etkinlik'),
    );
  }
});

test('the covers ride over the title only with motion on wide screens', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/magazin');
  const covers = page.locator('[data-slot=masthead-covers]');
  test.skip((await covers.count()) === 0, 'no post has a cover in this database');

  await expect(covers).toHaveAttribute('data-motion', 'on');
  const before = await covers.evaluate((node) => node.getBoundingClientRect().top);
  await page.mouse.wheel(0, 300);
  // Scrolled 300px, the covers rose more than that: the layer moves faster than the page.
  await expect
    .poll(async () => before - (await covers.evaluate((node) => node.getBoundingClientRect().top)))
    .toBeGreaterThan(330);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await expect(covers).not.toHaveAttribute('data-motion', /.*/);
  const title = await page.getByRole('heading', { level: 1 }).boundingBox();
  const box = await covers.boundingBox();
  // At rest the covers sit under the title.
  expect(box && title && box.y).toBeGreaterThanOrEqual((title?.y ?? 0) + (title?.height ?? 0));
});

/** Opens the first post in the list whose page passes `accept`; skips when none does. */
async function openPost(page: Page, accept: (page: Page) => Promise<boolean>) {
  await page.goto('/magazin');
  const hrefs = await page
    .locator(titles)
    .evaluateAll((links) => links.slice(0, 8).map((link) => link.getAttribute('href') ?? ''));
  for (const href of hrefs) {
    await page.goto(href);
    if (await accept(page)) return href;
  }
  test.skip(true, 'no such post in this database');
  return '';
}

test('a post has its title, byline, share button and article metadata', async ({ page }) => {
  const href = await openPost(page, () => Promise.resolve(true));
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toBeVisible();
  await expect(page.locator('[data-slot=post-byline]')).toContainText(/\d{4}/);
  await expect(page.getByRole('button', { name: 'Paylaş' })).toBeVisible();
  await expect(page.locator('meta[property="og:type"]')).toHaveAttribute('content', 'article');
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', new RegExp(`${href}$`));
  const jsonLd = await page.locator('script[type="application/ld+json"]').textContent();
  expect(JSON.parse(jsonLd ?? '{}')).toMatchObject({ headline: await heading.textContent() });

  await page.getByRole('link', { name: 'Magazin' }).first().click();
  await expect(page).toHaveURL(/\/magazin$/);
});

test('embedded works are whole, labelled and lead to their page', async ({ page }) => {
  await openPost(
    page,
    async (current) => (await current.locator('[data-slot=post-artwork]').count()) > 0,
  );
  const embed = page.locator('[data-slot=post-artwork]').first();
  await embed.scrollIntoViewIfNeeded();

  const image = embed.locator('img');
  await expect(image).toHaveJSProperty('complete', true);
  expect(await image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await expect(image).toHaveCSS('object-fit', 'contain');
  await expect(embed.locator('figcaption [data-variant=kunye]')).toBeVisible();
  await expect(embed.getByRole('link', { name: 'Esere git' })).toHaveAttribute(
    'href',
    /^\/@[^/]+\/[^/]+$/,
  );
});

test('an event post says when and where', async ({ page }) => {
  await openPost(page, async (current) => (await current.getByText('Ne zaman').count()) > 0);
  await expect(page.locator('dd.type-date')).toHaveText(/^\d{2}\.\d{2}$/);
  await expect(page.getByText('Nerede')).toBeVisible();
});

test('an unknown post answers 404', async ({ page }) => {
  const res = await page.goto('/magazin/boyle-bir-yazi-yok-abcd');
  expect(res?.status()).toBe(404);
});
