import { expect, test } from '@playwright/test';

import { waitForHomeHydration } from './hydration';

// The home page (ROADMAP 5.3): today's wall, the hang moment once per session, the
// label on tap and the magazine. The database may be empty (CI) or seeded (locally),
// and the home data is cached for a minute, so the checks hold for either.

const marker = '[data-slot=hang-moment]';
const items = '[data-slot=salon-item]';

test("today's wall shows public works or says it is empty", async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Bugünün duvarı' })).toBeAttached();

  const wall = page.locator('[data-wall=prusya]');
  const works = await wall.locator(items).count();
  if (works === 0) {
    await expect(wall.getByText('Duvar bugün boş.', { exact: false })).toBeVisible();
  } else {
    await expect(wall.getByText(/Bugün duvarda \d+ sanatçıdan \d+ eser var\./)).toBeVisible();
    await expect(wall.getByRole('link', { name: 'Keşfet' })).toHaveAttribute('href', '/kesfet');
  }

  // Nothing on the page is wider than the narrowest supported screen.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBe(0);
});

test('the works hang once per session', async ({ page }) => {
  await page.goto('/');
  await waitForHomeHydration(page);
  await expect(page.locator(marker)).toHaveAttribute('data-state', 'play');

  await page.reload();
  await waitForHomeHydration(page);
  await expect(page.locator(marker)).toHaveAttribute('data-state', 'rest');
  await expect(page.locator('html')).not.toHaveAttribute('data-hang', /.*/);
});

test('the works do not hang with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await waitForHomeHydration(page);
  await expect(page.locator(marker)).toHaveAttribute('data-state', 'rest');
  await expect(page.locator('html')).not.toHaveAttribute('data-hang', /.*/);
});

test('tapping a work on the wall opens its label', async ({ page }) => {
  await page.goto('/');
  await waitForHomeHydration(page);
  const first = page.locator(`[data-wall=prusya] ${items}`).first();
  test.skip((await first.count()) === 0, 'the wall is empty in this database');

  await first.getByRole('button').click();
  const label = page.getByRole('dialog');
  await expect(label).toBeVisible();
  const open = label.getByRole('link', { name: 'Esere git' });
  await expect(open).toHaveAttribute('href', /^\/@[^/]+\/[^/]+$/);

  await page.keyboard.press('Escape');
  await expect(label).toBeHidden();
  await expect(first.getByRole('button')).toBeFocused();
});
