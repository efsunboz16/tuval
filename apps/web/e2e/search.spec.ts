import { expect, test, type Page } from '@playwright/test';

// Search (ROADMAP 5.6): the /ara page with its tabs and the quick search in the header.
// The database may be empty (CI) or seeded (locally); checks that need results skip
// without them. "kedi" finds several seed works.

const QUERY = 'kedi';

test('the search form works without the script and keeps results out of search engines', async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/ara');
  await expect(page.getByRole('heading', { level: 1, name: 'Ara' })).toBeVisible();
  await expect(page.getByText('Sanatçı adı, eser başlığı ya da etiketle ara.')).toBeVisible();

  const field = page.getByRole('searchbox', { name: 'Arama' });
  await field.fill('Işık');
  await field.press('Enter');
  await expect(page).toHaveURL(/\/ara\?q=I%C5%9F%C4%B1k$/);
  await expect(field).toHaveValue('Işık');
  await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', /noindex/);
  await context.close();
});

test('a query too short to search says so', async ({ page }) => {
  await page.goto('/ara?q=a');
  await expect(page.getByText('Aramak için en az 2 harf yaz.')).toBeVisible();
});

test('results come in tabs with counts, the same in any Turkish case', async ({ page }) => {
  await page.goto(`/ara?q=${QUERY}`);
  const tabs = page.getByRole('navigation', { name: 'Sonuç türü' });
  test.skip((await tabs.count()) === 0, 'nothing matches in this database');

  const labels = await tabs.getByRole('link').allTextContents();
  expect(labels.map((label) => label.replace(/\d+/, 'n'))).toEqual([
    'Sanatçılar (n)',
    'Eserler (n)',
    'Kulüpler (n)',
  ]);
  // Folded like stored text: upper case and dotted capitals find the same.
  await page.goto(`/ara?q=${encodeURIComponent(QUERY.toLocaleUpperCase('tr-TR'))}`);
  expect(await tabs.getByRole('link').allTextContents()).toEqual(labels);

  await tabs.getByRole('link', { name: /^Eserler/ }).click();
  await expect(page).toHaveURL(/tur=eserler/);
  await expect(page.locator('[data-slot=grid-hang] > li').first()).toBeVisible();
  await expect(page.locator('[data-slot=grid-hang] a').first()).toHaveAttribute(
    'href',
    /^\/@[^/]+\/[^/]+$/,
  );

  await tabs.getByRole('link', { name: /^Kulüpler/ }).click();
  await expect(page).toHaveURL(/tur=kulupler/);
  // Clubs are listed as the directory lists them, or the tab says there are none.
  await expect(
    page.locator('[data-slot=club-list]').or(page.getByText(/için burada sonuç yok\./)),
  ).toBeVisible();
});

test('artists are found by name and shown as inventory cards', async ({ page }) => {
  await page.goto('/ara?q=sahinler&tur=sanatcilar');
  const card = page.locator('[data-slot=profile-card]').first();
  test.skip((await card.count()) === 0, 'no such artist in this database');
  await expect(card.getByRole('link')).toHaveAttribute('href', /^\/@[^/]+$/);
});

/** Opens quick search with the shortcut; retried until the header has hydrated. */
async function openQuickSearch(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Hızlı arama' });
  await expect(async () => {
    await page.keyboard.press('Control+k');
    await expect(dialog).toBeVisible({ timeout: 1000 });
  }).toPass();
  return dialog;
}

test('quick search opens from anywhere with Ctrl K and goes to all results', async ({ page }) => {
  await page.goto('/kesfet');
  const dialog = await openQuickSearch(page);
  const field = dialog.getByRole('combobox', { name: 'Arama' });
  await expect(field).toBeFocused();

  await field.fill(QUERY);
  await expect(dialog.getByRole('status')).toHaveText(/sonuç|Sonuç yok\./);
  // Enter without choosing an option: all results on the search page.
  await field.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/ara\\?q=${QUERY}$`));
  await expect(dialog).toBeHidden();
});

test('quick search options are reached with the arrow keys', async ({ page }) => {
  await page.goto('/');
  const dialog = await openQuickSearch(page);
  const field = dialog.getByRole('combobox', { name: 'Arama' });
  await field.fill(QUERY);
  await expect(dialog.getByRole('status')).toHaveText(/sonuç|Sonuç yok\./);
  const options = dialog.getByRole('option');
  // The last option is always "all results".
  test.skip((await options.count()) < 2, 'nothing matches in this database');

  await field.press('ArrowDown');
  const first = options.first();
  await expect(first).toHaveAttribute('aria-selected', 'true');
  await expect(field).toHaveAttribute(
    'aria-activedescendant',
    (await first.getAttribute('id')) ?? '',
  );
  await field.press('ArrowUp');
  await expect(field).not.toHaveAttribute('aria-activedescendant', /.+/);
  await field.press('ArrowUp');
  await expect(options.last()).toHaveAttribute('aria-selected', 'true');

  await field.press('ArrowDown');
  await field.press('ArrowDown');
  await field.press('Enter');
  await expect(page).toHaveURL(/\/@[^/]+(\/[^/]+)?$/);
});

test('the header search opens the dialog and Escape gives focus back', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/magazin');
  const trigger = page.locator('header').getByRole('link', { name: 'Ara' });
  await expect(trigger).toHaveAttribute('href', '/ara');
  const dialog = page.getByRole('dialog', { name: 'Hızlı arama' });
  await expect(async () => {
    await trigger.click();
    await expect(dialog).toBeVisible({ timeout: 1000 });
  }).toPass();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(page).toHaveURL(/\/magazin$/);
});
