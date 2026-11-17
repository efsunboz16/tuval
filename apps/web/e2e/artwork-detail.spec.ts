import path from 'node:path';

import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { createAccount, uniqueSurname } from './accounts';

// The artwork detail page /@username/slug (ROADMAP 4.7). Works are uploaded through the
// development page, so this needs a build with DEV_WEB_UPLOAD=true (CI's e2e build).

const IMAGE = path.join(import.meta.dirname, 'fixtures', 'avatar.png');

async function upload(page: Page, title: string) {
  await page.goto('/panel/eser-yukle');
  await page.getByLabel('Görsel').setInputFiles(IMAGE);
  await page.getByLabel('Eser adı').fill(title);
  await page.getByRole('button', { name: 'Yükle' }).click();
  await expect(page.getByText(`“${title}” hazır.`)).toBeVisible({ timeout: 45_000 });
}

test('a work opens from the portfolio on its own ground, with label, zoom and likes', async ({
  page,
  request,
  browser,
}) => {
  test.skip(process.env.DEV_WEB_UPLOAD !== 'true', 'uploads through the development page');
  test.setTimeout(120_000);
  const name = `Lale ${uniqueSurname('Su')}`;
  const { username } = await createAccount(page, request, name, 'detail');
  await upload(page, 'Kıyıda Sabah');
  await upload(page, 'Akşam Işığı');

  // From the wall to the work.
  await page.goto(`/@${username}`);
  await page
    .locator('[data-block="Gallery"]')
    .getByRole('link')
    .filter({ has: page.getByRole('img', { name: /^Kıyıda Sabah, / }) })
    .click();
  await expect(page).toHaveURL(
    new RegExp(`/@${username.replace('.', '\\.')}/kiyida-sabah-[a-z0-9]+$`),
  );
  const url = page.url();

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Kıyıda Sabah, ${name}`);
  await expect(page.locator('cite', { hasText: 'Kıyıda Sabah' })).toBeVisible();
  // The ground is the work's tint, not one of the walls.
  await expect(page.locator('[data-page-wall="tint"]')).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'Sanatçının diğer eserleri' })).toBeVisible();
  await expect(
    page.locator('[data-slot="line-hang"]').getByRole('img', { name: /^Akşam Işığı, / }),
  ).toBeVisible();

  // The artist sees the count, not a like button.
  await expect(page.getByText('Henüz beğeni yok')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Beğen/ })).toHaveCount(0);

  // Zoom view: opens from the picture, Esc closes it.
  await page.getByRole('button', { name: 'Kıyıda Sabah eserini büyüt' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // A visitor is asked to sign in first, and comes back here afterwards.
  const visitor = await browser.newPage();
  await visitor.goto(url);
  await expect(visitor.getByRole('link', { name: /Beğenmek için giriş yap/ })).toHaveAttribute(
    'href',
    /^\/giris\?sonra=/,
  );
  await expect(visitor.locator('meta[property="og:image"]')).toHaveAttribute('content', /\/og-/);
  const data = JSON.parse(
    (await visitor.locator('script[type="application/ld+json"]').textContent()) ?? 'null',
  ) as Record<string, unknown>;
  expect(data).toMatchObject({ '@type': 'VisualArtwork', name: 'Kıyıda Sabah' });
  // An old title in the link still finds the work, at its current address.
  await visitor.goto(url.replace('kiyida-sabah', 'eski-baslik'));
  await expect(visitor).toHaveURL(url);
  await visitor.close();

  // Another artist likes it, and takes it back.
  const fanContext = await browser.newContext();
  const fan = await fanContext.newPage();
  await createAccount(fan, request, `Nil ${uniqueSurname('Ay')}`, 'fan');
  await fan.goto(url);
  const like = fan.getByRole('button', { name: /^Beğen/ });
  await expect(like).toHaveAttribute('aria-pressed', 'false');
  await like.click();
  await expect(like).toHaveAttribute('aria-pressed', 'true');
  await expect(like).toHaveAccessibleName('Beğen, 1 beğeni');
  // Saved, not only shown: the request is done once the button is usable again.
  await expect(like).toBeEnabled();
  await fan.reload();
  await expect(fan.getByRole('button', { name: 'Beğen, 1 beğeni' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await fan.getByRole('button', { name: /^Beğen/ }).click();
  await expect(fan.getByRole('button', { name: /^Beğen/ })).toHaveAttribute(
    'aria-pressed',
    'false',
  );

  await fan.emulateMedia({ reducedMotion: 'reduce' });
  const { violations } = await new AxeBuilder({ page: fan })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map((violation) => violation.id)).toEqual([]);
  await fanContext.close();
});

test('an unknown work answers 404', async ({ page }) => {
  const res = await page.goto('/@boyle.biri.yok/hicbir-sey-zzzz');
  expect(res?.status()).toBe(404);
});
