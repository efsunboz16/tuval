import path from 'node:path';

import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { createAccount, uniqueSurname } from './accounts';

// The portfolio page /@username (ROADMAP 4.6): blocks, the wall, works and SEO.

const IMAGE = path.join(import.meta.dirname, 'fixtures', 'avatar.png');

/** The page's JSON-LD, parsed, or null when there is none. */
async function jsonLd(page: Page): Promise<{ '@graph': Record<string, unknown>[] } | null> {
  const scripts = page.locator('script[type="application/ld+json"]');
  if ((await scripts.count()) === 0) return null;
  return JSON.parse((await scripts.first().textContent()) ?? 'null') as {
    '@graph': Record<string, unknown>[];
  };
}

test('a new portfolio is described for search and sharing, with an empty wall', async ({
  page,
  request,
  browser,
}) => {
  const name = `Ece ${uniqueSurname('Tan')}`;
  const { username } = await createAccount(page, request, name, 'portfolio');

  // Its owner gets their own empty-state sentence.
  await expect(page.getByText('Henüz eser yok. İlk eserini telefonundan ekle.')).toBeVisible();

  const visitor = await browser.newPage();
  await visitor.goto(`/@${username}`);
  await expect(visitor.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(visitor.getByText('Henüz eser yok.')).toBeVisible();
  await expect(visitor.getByRole('button', { name: 'Paylaş' })).toBeVisible();

  await expect(visitor).toHaveTitle(new RegExp(`^${name}`));
  await expect(visitor.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    new RegExp(`/@${username.replace('.', '\\.')}$`),
  );
  await expect(visitor.locator('meta[property="og:type"]')).toHaveAttribute('content', 'profile');
  await expect(visitor.locator('meta[name="robots"]')).toHaveCount(0);

  const data = await jsonLd(visitor);
  expect(data?.['@graph'][0]).toMatchObject({ '@type': 'Person', name });
  await visitor.close();
});

test('a minor’s portfolio asks not to be indexed and carries no structured data', async ({
  page,
  request,
}) => {
  const { username } = await createAccount(page, request, `Su ${uniqueSurname('Er')}`, 'minor', {
    minor: true,
  });
  await page.goto(`/@${username}`);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  expect(await jsonLd(page)).toBeNull();
});

test('uploaded works hang on the wall at their proportions and in the structured data', async ({
  page,
  request,
}) => {
  test.skip(process.env.DEV_WEB_UPLOAD !== 'true', 'uploads through the development page');

  const name = `Arda ${uniqueSurname('Gök')}`;
  const { username } = await createAccount(page, request, name, 'portfolio-works');

  for (const title of ['Kıyıda Sabah', 'Akşam Işığı']) {
    await page.goto('/panel/eser-yukle');
    await page.getByLabel('Görsel').setInputFiles(IMAGE);
    await page.getByLabel('Eser adı').fill(title);
    await page.getByRole('button', { name: 'Yükle' }).click();
    await expect(page.getByText(`“${title}” hazır.`)).toBeVisible({ timeout: 45_000 });
  }

  await page.goto(`/@${username}`);
  const wall = page.locator('[data-block="Gallery"]');
  await expect(wall).toHaveAttribute('data-hanging', 'salon');
  const works = wall.locator('[data-slot="artwork-image"]');
  await expect(works).toHaveCount(2);

  // In upload order, whole (never cropped), linking to their pages.
  await expect(wall.getByRole('img').first()).toHaveAttribute('alt', /^Kıyıda Sabah, /);
  for (const box of await works.evaluateAll((nodes) =>
    nodes.map((node) => {
      const rect = node.getBoundingClientRect();
      return {
        ratio: rect.width / rect.height,
        expected: Number(node.getAttribute('data-aspect')),
      };
    }),
  )) {
    expect(box.ratio).toBeCloseTo(box.expected, 1);
  }
  await expect(wall.getByRole('link').first()).toHaveAttribute(
    'href',
    new RegExp(`^/@${username.replace('.', '\\.')}/kiyida-sabah-[a-z0-9]+$`),
  );

  // The first work is the share image; both are listed as the artist's works.
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /\/og-/);
  const data = await jsonLd(page);
  expect(data?.['@graph'].filter((node) => node['@type'] === 'VisualArtwork')).toHaveLength(2);

  // A hung wall passes the same accessibility check as every other page (a11y.spec.ts).
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map((violation) => violation.id)).toEqual([]);
});
