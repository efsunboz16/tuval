import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { signUpVerified } from './accounts';

// Automated accessibility check (DESIGN.md §9: contrast AA, labels, landmarks).
// axe is the engine behind Lighthouse's accessibility score; any violation fails.

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

// Measured at rest: with reduced motion the wall colour switches at once (no
// half-way colours mid-transition) and the rotunda is a flat strip (no works
// turned in 3D and pushed off screen, whose background axe cannot resolve).
test.use({ contextOptions: { reducedMotion: 'reduce' } });

async function expectNoViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const summary = violations.flatMap(({ id, impact, nodes }) =>
    nodes.map(
      (node) =>
        `${id} (${impact ?? 'n/a'}) ${node.target.join(' ')}: ${node.html.slice(0, 120)} → ${
          node.any[0]?.message ?? node.failureSummary ?? ''
        }`,
    ),
  );
  expect(summary, `axe violations on ${page.url()}`).toEqual([]);
}

const PUBLIC_PAGES = [
  '/',
  '/kesfet',
  '/kesfet?gorunum=izgara',
  '/magazin',
  '/ara',
  '/ara?q=kedi',
  '/giris',
  '/kayit',
  '/sifre-sifirla',
  '/kvkk',
  '/kullanim-sartlari',
];

for (const path of PUBLIC_PAGES) {
  test(`${path} has no accessibility violations`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole('main')).toBeVisible();
    await expectNoViolations(page);
  });
}

test('a magazine post has no accessibility violations', async ({ page }) => {
  await page.goto('/magazin');
  const first = page.locator('ol h2 a').first();
  test.skip((await first.count()) === 0, 'the magazine is empty in this database');
  await first.click();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expectNoViolations(page);
});

test('quick search has no accessibility violations', async ({ page }) => {
  await page.goto('/');
  const dialog = page.getByRole('dialog', { name: 'Hızlı arama' });
  await expect(async () => {
    await page.keyboard.press('Control+k');
    await expect(dialog).toBeVisible({ timeout: 1000 });
  }).toPass();
  await dialog.getByRole('combobox').fill('kedi');
  await expect(dialog.getByRole('status')).toHaveText(/sonuç|Sonuç yok\./);
  await expectNoViolations(page);
});

test('/tasarim has no accessibility violations', async ({ page }) => {
  // The longest page: every token, component and hanging.
  test.setTimeout(120_000);
  await page.goto('/tasarim');
  await expect(page.getByRole('heading', { level: 1, name: 'Tasarım sistemi' })).toBeVisible();
  await expectNoViolations(page);
});

test('signed-in pages have no accessibility violations', async ({ page, request }) => {
  test.setTimeout(120_000);
  await signUpVerified(page, request, 'Derya Ak', 'a11y');
  await expectNoViolations(page);

  await page.getByRole('link', { name: 'Devam et' }).click();
  await expect(page).toHaveURL('/hosgeldin');
  // The username check settles before the form is complete.
  await expect(page.getByRole('button', { name: 'Portfolyoma git' })).toBeEnabled();
  await expectNoViolations(page);

  const username = await page.getByLabel('Kullanıcı adı').inputValue();
  await page.getByRole('button', { name: 'Portfolyoma git' }).click();
  await expect(page).toHaveURL(`/@${username}`, { timeout: 15_000 });
  await expectNoViolations(page);

  await page.goto('/panel');
  await expect(page.getByRole('navigation', { name: 'Panel menüsü' })).toBeVisible();
  await expectNoViolations(page);

  // The panel's sections (ROADMAP 4.8).
  for (const [path, heading] of [
    ['/panel/eserler', 'Eserlerim'],
    ['/panel/portfolyo', 'Portfolyo'],
    ['/panel/profil', 'Profil'],
    ['/panel/hesap', 'Hesap'],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    await expectNoViolations(page);
  }

  // Only in builds with the development upload (ROADMAP 4.5).
  if (process.env.DEV_WEB_UPLOAD === 'true') {
    await page.goto('/panel/eser-yukle');
    await expect(page.getByLabel('Görsel')).toBeVisible();
    await page.getByLabel('Görünürlük').selectOption('public');
    await expectNoViolations(page);
  }
});
