import { expect, test, type Locator, type Page } from '@playwright/test';

// Art components (ROADMAP 3.5) on the development page, with the generated
// fixture works. CI reaches /tasarim through DEV_PAGES=true.

const isMobile = () => test.info().project.name === 'mobile';

async function openDesignPage(page: Page) {
  await page.goto('/tasarim');
  await expect(page.getByRole('heading', { level: 2, name: 'Sanat bileşenleri' })).toBeVisible();
}

const section = (page: Page, name: string | RegExp) =>
  page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name }) });

/** Rendered box ratio of each artwork image inside `scope`. */
async function boxRatios(scope: Locator) {
  return scope.locator('[data-slot="artwork-image"]').evaluateAll((nodes) =>
    nodes.map((node) => {
      const box = node.getBoundingClientRect();
      return {
        ratio: box.width / box.height,
        expected: Number(node.getAttribute('data-aspect')),
      };
    }),
  );
}

test('artworks keep their proportions and the page never scrolls sideways', async ({ page }) => {
  await openDesignPage(page);

  for (const name of ['Salon duvarı', /^Göz hizası/, 'Izgara']) {
    const ratios = await boxRatios(section(page, name));
    expect(ratios.length).toBe(8);
    for (const { ratio, expected } of ratios) expect(ratio).toBeCloseTo(expected, 1);
  }

  // Images are contained, never cropped (DESIGN.md §1).
  const fits = await page
    .locator('[data-slot="artwork-image"] img')
    .evaluateAll((imgs) => imgs.map((img) => getComputedStyle(img).objectFit));
  expect(new Set(fits)).toEqual(new Set(['contain']));

  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize()?.width ?? 0,
  );
});

test('the salon fills each row to the wall edge and centres works in their row', async ({
  page,
}) => {
  await openDesignPage(page);
  const wall = section(page, 'Salon duvarı').locator('[data-slot="salon-wall"]');
  const wallBox = await wall.boundingBox();
  const items = await wall.locator('li').evaluateAll((nodes) =>
    nodes.map((node) => {
      const box = node.getBoundingClientRect();
      return { top: box.top, bottom: box.bottom, right: box.right, mid: box.top + box.height / 2 };
    }),
  );
  if (!wallBox) throw new Error('no wall');

  // Group into rows by vertical centre.
  const rows: (typeof items)[] = [];
  for (const item of items) {
    const row = rows.find((r) => r[0] && Math.abs(r[0].mid - item.mid) < 2);
    if (row) row.push(item);
    else rows.push([item]);
  }
  expect(rows.length).toBeGreaterThan(1);
  // Every full row (all but the last) ends at the wall's right edge.
  for (const row of rows.slice(0, -1)) {
    const right = Math.max(...row.map((item) => item.right));
    expect(Math.abs(right - (wallBox.x + wallBox.width))).toBeLessThan(2);
  }
  // On phones about two works a row (DESIGN.md §5.2).
  if (isMobile()) expect(items.length / rows.length).toBeLessThanOrEqual(2.7);
});

test('the full label leaves out what is missing and writes dimensions height first', async ({
  page,
}) => {
  await openDesignPage(page);
  const line = section(page, /^Göz hizası/);
  const labels = line.locator('[data-slot="wall-label"]');

  const kiyi = labels.filter({ hasText: 'Kıyı, Öğleden Sonra' });
  await expect(kiyi).toContainText('Kâğıt üzerine suluboya');
  await expect(kiyi).toContainText('29,7 × 42 cm');

  // No year, no comma.
  const ritim = labels.filter({ hasText: 'Dikey Ritim' });
  await expect(ritim.locator('cite')).toHaveText('Dikey Ritim');

  // No size known, no dimensions line; the medium note replaces the technique.
  await expect(labels.filter({ hasText: 'Katmanlar' })).not.toContainText('cm');
  await expect(labels.filter({ hasText: 'Izgara No. 3' })).toContainText(
    'Linol baskı, el boyaması',
  );

  // Alt text: "{title}, {artist}, {technique}".
  await expect(
    line.getByRole('img', { name: 'Kıyı, Öğleden Sonra, Deniz Kaya, Kâğıt üzerine suluboya' }),
  ).toBeAttached();
});

test('the lightbox zooms, pans and gives focus back on Escape', async ({ page }) => {
  await openDesignPage(page);
  const trigger = page.getByRole('button', { name: 'İki Alan eserini büyüt' });
  await trigger.scrollIntoViewIfNeeded();
  await trigger.click();

  const dialog = page.getByRole('dialog', { name: 'İki Alan, Elif Aydın' });
  await expect(dialog).toBeVisible();
  const stage = dialog.locator('[data-slot="lightbox-stage"]');
  await expect(stage).toBeFocused();
  await expect(stage).toHaveAttribute('data-scale', '1.00');

  // Keyboard zoom, then back to fit.
  await page.keyboard.press('+');
  await expect(stage).toHaveAttribute('data-scale', '1.50');
  await page.keyboard.press('0');
  await expect(stage).toHaveAttribute('data-scale', '1.00');

  // Wheel zoom.
  const box = await stage.boundingBox();
  if (!box) throw new Error('no stage');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -400);
  await expect
    .poll(async () => Number(await stage.getAttribute('data-scale')))
    .toBeGreaterThan(1.5);

  // Drag moves the zoomed picture.
  const img = stage.locator('img');
  const before = await img.evaluate((node) => (node as HTMLElement).style.transform);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 80, box.y + box.height / 2 - 40, { steps: 5 });
  await page.mouse.up();
  await expect
    .poll(() => img.evaluate((node) => (node as HTMLElement).style.transform))
    .not.toBe(before);

  // The toolbar zooms back out to fit.
  await dialog.getByRole('button', { name: 'Sığdır' }).click();
  await expect(stage).toHaveAttribute('data-scale', '1.00');

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('the rotunda is a flat native strip on phones and with reduced motion', async ({ page }) => {
  if (!isMobile()) await page.emulateMedia({ reducedMotion: 'reduce' });
  await openDesignPage(page);
  const rotunda = section(page, /^Rotunda/);
  const track = rotunda.locator('[data-slot="line-hang-track"]');
  await track.scrollIntoViewIfNeeded();
  await page.waitForLoadState('networkidle');

  await expect(track).not.toHaveAttribute('data-motion', 'on');
  await expect(track).toHaveCSS('overflow-x', 'auto');
  const turns = await rotunda
    .locator('[data-slot="line-hang-item"]')
    .evaluateAll((items) => items.map((item) => getComputedStyle(item).transform));
  expect(new Set(turns)).toEqual(new Set(['none']));
});

test('on a wide screen the rotunda is pinned and turns its works', async ({ page }) => {
  test.skip(isMobile(), 'desktop only');
  await openDesignPage(page);
  const rotunda = section(page, /^Rotunda/);
  const track = rotunda.locator('[data-slot="line-hang-track"]');
  await expect(track).toHaveAttribute('data-motion', 'on');

  // Some work away from the centre is turned.
  const turned = await rotunda
    .locator('[data-slot="line-hang-item"]')
    .evaluateAll((items) => items.some((item) => getComputedStyle(item).transform !== 'none'));
  expect(turned).toBe(true);
});
