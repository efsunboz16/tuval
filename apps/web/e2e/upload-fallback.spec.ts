import AxeBuilder from '@axe-core/playwright';
import { devices, expect, test, type Page } from '@playwright/test';

// /m/yukle/[token] (ROADMAP 7.3): where the QR code leads when the app does not open it.
// The page never sends the token anywhere, so any well-formed token shows it.

const TOKEN = 'Q'.repeat(21) + '_' + 'x'.repeat(21);
const PATH = `/m/yukle/${TOKEN}`;

async function expectNoViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(' ')}`)).toEqual([]);
}

test('on a computer it says to read the code with the phone', async ({ page }) => {
  const res = await page.goto(PATH);
  expect(res?.status()).toBe(200);
  // The token is a capability: not handed on, not indexed.
  expect(res?.headers()['referrer-policy']).toBe('no-referrer');
  await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', /noindex/);

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bu kodu telefonunla okut');
  await expect(page.getByRole('link', { name: 'Eserlerime git' })).toHaveAttribute(
    'href',
    '/panel/eserler',
  );
  await expect(page.getByRole('link', { name: 'Uygulamada aç' })).toHaveCount(0);
  await expectNoViolations(page);
});

test('a link that is not a code is not found', async ({ page }) => {
  expect((await page.goto('/m/yukle/kisa'))?.status()).toBe(404);
});

test('on a phone it explains, opens the app and says where it comes from', async ({
  browser,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'emulates its own phone');
  const phone = await browser.newContext({ ...devices['Pixel 7'], baseURL, locale: 'tr-TR' });
  try {
    const page = await phone.newPage();
    await page.goto(PATH);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Eserlerini Tuval uygulamasıyla ekliyorsun',
    );
    await expect(page.getByRole('link', { name: 'Uygulamada aç' })).toHaveAttribute(
      'href',
      `tuval://m/yukle/${TOKEN}`,
    );
    await expect(page.getByRole('heading', { name: 'Uygulamayı indir' })).toBeVisible();
    await expect(
      page.getByText('Uygulama henüz mağazalarda değil.', { exact: false }),
    ).toBeVisible();
    await expectNoViolations(page);
  } finally {
    await phone.close();
  }
});

test('the app page says what the app is for', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('contentinfo').getByRole('link', { name: 'Uygulamayı indir' }).click();
  await expect(page).toHaveURL('/uygulama');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tuval uygulaması');
  await expect(page.getByRole('heading', { name: 'Uygulamayı indir' })).toBeVisible();
  await expectNoViolations(page);
});
