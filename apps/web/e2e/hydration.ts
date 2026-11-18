import { expect, type Page } from '@playwright/test';

/**
 * The home page has hydrated once the hang-moment marker leaves `pending`: its layout
 * effect runs only in the browser after React took over the server HTML.
 */
export async function waitForHomeHydration(page: Page) {
  await expect(page.locator('[data-slot=hang-moment]')).not.toHaveAttribute(
    'data-state',
    'pending',
  );
}
