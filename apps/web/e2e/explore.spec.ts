import { expect, test } from '@playwright/test';

// Keşfet (ROADMAP 5.4): the public gallery with its filters in the URL, two hangings and
// infinite scroll. The database may be empty (CI) or seeded (locally), and gallery pages
// are cached for a minute, so the checks hold for either.

const works = '[data-slot=salon-item], [data-slot=grid-hang] > li';

test('the gallery shows public works or says it is empty, without overflowing', async ({
  page,
}) => {
  await page.goto('/kesfet');
  await expect(page.getByRole('heading', { level: 1, name: 'Keşfet' })).toBeVisible();
  // The header marks Keşfet as the current page (in the menu sheet on phones).
  await expect(page.locator('header a[href="/kesfet"][aria-current=page]')).toHaveCount(1);

  const count = await page.locator(works).count();
  if (count === 0) {
    await expect(page.getByText('Galeride henüz eser yok.', { exact: false })).toBeVisible();
  } else {
    await expect(page.locator('[data-slot=salon-item] a').first()).toHaveAttribute(
      'href',
      /^\/@[^/]+\/[^/]+$/,
    );
  }

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBe(0);
});

test('order, technique and hanging are written to the URL', async ({ page }) => {
  await page.goto('/kesfet');

  const order = page.getByRole('navigation', { name: 'Sıralama' });
  await order.getByRole('link', { name: 'En çok beğenilen' }).click();
  await expect(page).toHaveURL(/\/kesfet\?sirala=begenilen$/);
  await expect(order.getByRole('link', { name: 'En çok beğenilen' })).toHaveAttribute(
    'aria-current',
    'page',
  );

  // The select is a client component: retry until the page has hydrated.
  const technique = page.getByRole('combobox', { name: 'Teknik' });
  await expect(async () => {
    await technique.click();
    await expect(page.getByRole('option', { name: 'Suluboya' })).toBeVisible({ timeout: 1000 });
  }).toPass();
  await page.getByRole('option', { name: 'Suluboya' }).click();
  await expect(page).toHaveURL(/\/kesfet\?teknik=suluboya&sirala=begenilen$/);
  await expect(technique).toHaveText('Suluboya');

  await page
    .getByRole('navigation', { name: 'Asma düzeni' })
    .getByRole('link', { name: 'Izgara' })
    .click();
  await expect(page).toHaveURL(/\/kesfet\?teknik=suluboya&sirala=begenilen&gorunum=izgara$/);
  await expect(page.locator('[data-slot=salon-item]')).toHaveCount(0);

  // Clearing the technique keeps the rest.
  await expect(async () => {
    await technique.click();
    await expect(page.getByRole('option', { name: 'Tüm teknikler' })).toBeVisible({
      timeout: 1000,
    });
  }).toPass();
  await page.getByRole('option', { name: 'Tüm teknikler' }).click();
  await expect(page).toHaveURL(/\/kesfet\?sirala=begenilen&gorunum=izgara$/);
});

test('a tag arrives by link, folded, and its chip removes it', async ({ page }) => {
  await page.goto(`/kesfet?etiket=${encodeURIComponent('İZMİR')}&gorunum=izgara`);
  const chip = page.getByRole('link', { name: '“izmir” etiketini kaldır' });
  await expect(chip).toHaveText('Etiket: izmir');
  await chip.click();
  await expect(page).toHaveURL(/\/kesfet\?gorunum=izgara$/);
  await expect(page.getByRole('link', { name: /etiketini kaldır/ })).toHaveCount(0);
});

test('a filter nothing matches offers to clear the filters', async ({ page }) => {
  await page.goto('/kesfet?etiket=boyle-bir-etiket-yok');
  await expect(page.getByText('Bu filtrelere uyan eser yok.')).toBeVisible();
  await page.getByRole('link', { name: 'Filtreleri temizle' }).click();
  await expect(page).toHaveURL(/\/kesfet$/);
});

test('the next page hangs as the end of the gallery comes near', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('/kesfet');
  const more = page.getByRole('link', { name: 'Daha fazla göster' });
  test.skip((await more.count()) === 0, 'the gallery fits on one page in this database');

  // Without the script the button is a plain link to the next page.
  await expect(more).toHaveAttribute('href', /^\/kesfet\?devam=/);
  const first = await page.locator(works).count();

  await more.scrollIntoViewIfNeeded();
  await expect(page.locator('[data-slot=load-more-page]').first()).toBeVisible();
  await expect(page.getByRole('status')).toHaveText(/\d+ eser daha asıldı\./);
  expect(await page.locator(works).count()).toBeGreaterThan(first);
});
