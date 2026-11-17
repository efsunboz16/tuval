import { expect, test, type Page } from '@playwright/test';

import { signUpVerified } from './accounts';

// The site shell (ROADMAP 3.4): header, mobile menu, footer, panel layout, wall
// colour on portfolio pages and where smooth scrolling is allowed.

const MAIN_SECTIONS = ['Keşfet', 'Magazin', 'Yarışmalar', 'Kulüpler'];
const TITANYUM = 'rgb(250, 250, 247)';
const VIRIDYAN = 'rgb(31, 74, 65)';

const isMobile = () => test.info().project.name === 'mobile';

const bodyBackground = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.body).backgroundColor);

test('the header offers the main sections, inline on desktop and in a menu on phones', async ({
  page,
}) => {
  await page.goto('/');
  const header = page.getByRole('banner');
  await expect(header.getByRole('link', { name: 'Tuval' })).toHaveAttribute('href', '/');
  await expect(header.getByRole('link', { name: 'Ara' })).toBeVisible();

  if (!isMobile()) {
    const nav = header.getByRole('navigation', { name: 'Ana menü' });
    for (const name of MAIN_SECTIONS) await expect(nav.getByRole('link', { name })).toBeVisible();
    await expect(header.getByRole('link', { name: 'Giriş yap' })).toBeVisible();
    await expect(header.getByRole('button', { name: 'Menüyü aç' })).toBeHidden();
    return;
  }

  await expect(header.getByRole('navigation', { name: 'Ana menü' })).toBeHidden();
  const trigger = header.getByRole('button', { name: 'Menüyü aç' });
  await trigger.click();
  const menu = page.getByRole('dialog', { name: 'Menü' });
  for (const name of MAIN_SECTIONS) await expect(menu.getByRole('link', { name })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Giriş yap' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Hesap oluştur' })).toBeVisible();

  // Escape closes it and gives focus back to the button.
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();

  // Choosing a link closes it as well.
  await trigger.click();
  await menu.getByRole('link', { name: 'Giriş yap' }).click();
  await expect(page).toHaveURL('/giris');
  await expect(menu).toBeHidden();
});

test('the footer links to the legal pages and the skip link comes first', async ({ page }) => {
  await page.goto('/kvkk');
  const footer = page.getByRole('contentinfo');
  for (const name of ['Hakkında', 'KVKK aydınlatma metni', 'Kullanım şartları', 'Çerezler']) {
    await expect(footer.getByRole('link', { name })).toBeVisible();
  }

  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'İçeriğe geç' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await expect(page.getByRole('main')).toHaveAttribute('id', 'icerik');
});

test('a portfolio takes its wall colour, the panel is paper with its own menu', async ({
  page,
  request,
}) => {
  await signUpVerified(page, request, 'Arda Taş', 'shell');
  await page.getByRole('link', { name: 'Devam et' }).click();
  await page.locator('label', { hasText: 'Viridyan' }).click();
  await page.getByRole('button', { name: 'Portfolyoma git' }).click();
  await expect(page).toHaveURL(/\/@arda\.?tas\d*$/, { timeout: 15_000 });

  // The page, header included, stands on the wall; the colour fades in on navigation.
  await expect.poll(() => bodyBackground(page)).toBe(VIRIDYAN);
  expect(await page.evaluate(() => getComputedStyle(document.body).transitionDuration)).toContain(
    '0.42s',
  );
  await expect(page.getByRole('heading', { level: 1, name: 'Arda Taş' })).toHaveCSS(
    'color',
    TITANYUM,
  );

  // Client-side to the panel: back on paper, the wall colour fading out.
  await page.getByRole('button', { name: 'Arda Taş hesap menüsü' }).click();
  await page.getByRole('menuitem', { name: 'Panel' }).click();
  await expect(page).toHaveURL('/panel');
  await expect.poll(() => bodyBackground(page)).toBe(TITANYUM);

  const panelNav = page.getByRole('navigation', { name: 'Panel menüsü' });
  await expect(panelNav.getByRole('link', { name: 'Genel bakış' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(panelNav.getByRole('link', { name: 'Eserlerim' })).not.toHaveAttribute(
    'aria-current',
  );
  // A working surface: no site footer.
  await expect(page.getByRole('contentinfo')).toHaveCount(0);
  // The section row scrolls inside itself; the page never scrolls sideways (360px).
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize()?.width ?? 0,
  );
});

/**
 * The home page's server status line only changes once client code runs, so it
 * marks hydration. (networkidle is not reliable on a production server.)
 */
async function waitForHydration(page: Page) {
  await expect(page.getByText('Kontrol ediliyor…')).toBeHidden();
}

test.describe('smooth scrolling', () => {
  test('runs on the home page on desktop only', async ({ page }) => {
    await page.goto('/');
    // Hydrated, so a missing class means Lenis really did not start.
    await waitForHydration(page);
    if (isMobile()) {
      await expect(page.locator('html')).not.toHaveClass(/\blenis\b/);
    } else {
      await expect(page.locator('html')).toHaveClass(/\blenis\b/);
    }

    // Pages that do not ask for it never get it, and leaving the home page stops it.
    await page.getByRole('contentinfo').getByRole('link', { name: 'Kullanım şartları' }).click();
    await expect(page).toHaveURL('/kullanim-sartlari');
    await expect(page.locator('html')).not.toHaveClass(/\blenis\b/);
  });

  test('stays off with reduced motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await waitForHydration(page);
    await expect(page.locator('html')).not.toHaveClass(/\blenis\b/);
  });
});

test('the site has icons for browser tabs and home screens', async ({ page, request }) => {
  await page.goto('/');
  for (const rel of ['icon', 'apple-touch-icon']) {
    const hrefs = await page
      .locator(`head link[rel="${rel}"]`)
      .evaluateAll((links) => links.map((link) => link.getAttribute('href') ?? ''));
    expect(hrefs, rel).not.toEqual([]);
    for (const href of hrefs) {
      expect((await request.get(href)).status(), href).toBe(200);
    }
  }
  // Browsers still ask for /favicon.ico on their own (and for non-HTML responses).
  const ico = await request.get('/favicon.ico');
  expect(ico.status()).toBe(200);
  expect(ico.headers()['content-type']).toMatch(/icon/);
});
