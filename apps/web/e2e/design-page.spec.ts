import { expect, test } from '@playwright/test';
import { PALETTE, TYPE_ROLES, WALL_THEMES, type TypeRoleName } from '@tuval/tokens';

// The design reference page (ROADMAP 3.7): tokens as the app paints them, the
// type scale, and the Turkish character line in every loaded weight.

const isMobile = () => test.info().project.name === 'mobile';

function rgb(hex: string): string {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgb(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255})`;
}

test.beforeEach(async ({ page }) => {
  await page.goto('/tasarim');
  await expect(page.getByRole('heading', { level: 1, name: 'Tasarım sistemi' })).toBeVisible();
});

test('the Turkish line is drawn with the web fonts in every weight and style', async ({ page }) => {
  const lines = page.locator('[data-slot="turkish-line"]');
  // Schibsted 400–900, Newsreader 400–700 upright and italic, Plex Mono 400 and 500.
  await expect(lines).toHaveCount(16);
  await expect(lines.first()).toContainText('Ğğ Iı İi Şş Çç Öö Üü');

  const unloaded = await lines.evaluateAll(async (items) => {
    const missing: string[] = [];
    for (const item of items) {
      const sample = item.querySelector('[lang="tr"]');
      if (!(sample instanceof HTMLElement)) continue;
      const style = getComputedStyle(sample);
      // Only the web font itself: next/font's fallback faces point at local()
      // system fonts (Arial) that a Linux runner does not have.
      const family = style.fontFamily.split(',')[0]?.trim() ?? '';
      const font = `${style.fontStyle} ${style.fontWeight} 32px ${family}`;
      try {
        // The faces covering the text; empty means nothing but a system font would draw it.
        const faces = await document.fonts.load(font, sample.textContent ?? '');
        if (faces.length === 0 || faces.some((face) => face.status !== 'loaded')) {
          missing.push(font);
        }
      } catch (error) {
        missing.push(`${font}: ${String(error)}`);
      }
    }
    return missing;
  });
  expect(unloaded).toEqual([]);
});

test('swatches show the token values the app paints with', async ({ page }) => {
  for (const [token, hex] of Object.entries(PALETTE)) {
    await expect(
      page.locator(`[data-slot="swatch"][data-token="${token}"] [data-slot="swatch-chip"]`),
    ).toHaveCSS('background-color', rgb(hex));
  }
  for (const [wall, theme] of Object.entries(WALL_THEMES)) {
    const card = page.locator(`[data-slot="wall-swatch"][data-wall="${wall}"]`);
    await expect(card).toHaveCSS('background-color', rgb(theme.background));
    await expect(card.locator('cite')).toHaveCSS('color', rgb(theme.text));
    await expect(card.locator('.type-label-info')).toHaveCSS('color', rgb(theme.muted));
  }
});

test('every type role is applied (each class exists in the CSS)', async ({ page }) => {
  const roles = Object.keys(TYPE_ROLES) as TypeRoleName[];
  for (const name of roles) {
    const role = TYPE_ROLES[name];
    const sample = page.locator(`[data-slot="type-role"][data-role="${name}"] p`);
    const size = await sample.evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
    if ('fluid' in role) {
      // Between the clamp's minimum and the role's largest size.
      const min = Number(/clamp\((\d+)px/.exec(role.fluid)?.[1]);
      expect(size, name).toBeGreaterThanOrEqual(min);
      expect(size, name).toBeLessThanOrEqual(role.size);
    } else {
      expect(size, name).toBe(role.size);
    }
  }
  // The poster really is the poster.
  const poster = page.locator('[data-role="poster"] p');
  await expect(poster).toHaveCSS('font-weight', '800');
  if (!isMobile()) {
    expect(
      await poster.evaluate((element) => parseFloat(getComputedStyle(element).fontSize)),
    ).toBeGreaterThan(150);
  }
});

test('the contents list leads to each section', async ({ page }) => {
  const contents = page.getByRole('navigation', { name: 'Bu sayfada' });
  await contents.getByRole('link', { name: 'Türkçe karakterler' }).click();
  await expect(page).toHaveURL(/#turkce$/);
  await expect(
    page.getByRole('heading', { level: 2, name: 'Türkçe karakterler' }),
  ).toBeInViewport();

  await contents.getByRole('link', { name: 'Sanat bileşenleri' }).click();
  await expect(page).toHaveURL(/#sanat$/);
});
